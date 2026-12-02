import { useCallback, useEffect, useMemo, useState } from 'react'
import KioskScreen from './screens/KioskScreen'
import TillScreen from './screens/TillScreen'
import KitchenScreen from './screens/KitchenScreen'
import PreOrderScreen from './screens/PreOrderScreen'
import AdminScreen from './screens/AdminScreen'
import StaffLogin from './screens/StaffLogin'
import type { Session } from '@supabase/supabase-js'
import { BOX_SIZES, FLAVOURS, INITIAL_ORDERS, INITIAL_STOCK } from './data/mock'
import { isBackendEnabled, supabase } from './lib/supabase'
import {
  extendOrderExpiry,
  fetchMenu,
  fetchOrders,
  insertFlavour,
  insertOrder,
  saveBoxSize,
  saveCustomerEmail,
  saveFlavour,
  saveStock,
  setOrderStatus,
  subscribeOrders,
  updateOrderMeta,
} from './lib/backend'
import type { Box, BoxSizeOption, Flavour, Order, OrderStatus, StockMap } from './types'

const APPS = ['kiosk', 'till', 'kitchen', 'preorder', 'admin'] as const
type AppId = (typeof APPS)[number]

const LABELS: Record<AppId, string> = {
  kiosk: '🛒 Kiosk',
  till: '🖥️ Till',
  kitchen: '📋 Kitchen',
  preorder: '🌐 Pre-Order',
  admin: '⚙️ Admin',
}

const STAFF_APPS: AppId[] = ['till', 'kitchen', 'admin']
const NAV_APPS: AppId[] = ['kiosk', 'till', 'kitchen', 'preorder', 'admin']

function DevJump() {
  const [open, setOpen] = useState(false)
  return (
    <div className="dev-jump">
      {open && (
        <div className="dev-jump-menu">
          {NAV_APPS.map(id => (
            <a key={id} href={`/${id}`} className="dev-jump-link">
              {LABELS[id]}
            </a>
          ))}
        </div>
      )}
      <button type="button" className="dev-jump-btn" onClick={() => setOpen(current => !current)}>
        Navigator
      </button>
    </div>
  )
}

function readApp(): AppId | null {
  if (typeof window === 'undefined') return null
  const path = window.location.pathname.replace(/^\/+|\/+$/g, '')
  if ((APPS as readonly string[]).includes(path)) return path as AppId
  // Legacy ?app= links still work for old bookmarks.
  const param = new URLSearchParams(window.location.search).get('app')
  return param && (APPS as readonly string[]).includes(param) ? (param as AppId) : null
}

export default function App() {
  const pinnedApp = useMemo(() => readApp(), [])
  const app = useMemo<AppId>(() => pinnedApp ?? 'till', [pinnedApp])
  const backendEnabled = useMemo(() => isBackendEnabled(), [])
  const [orders, setOrders] = useState<Order[]>(() => (isBackendEnabled() ? [] : INITIAL_ORDERS))
  const [stock, setStock] = useState<StockMap>(() => (isBackendEnabled() ? {} : INITIAL_STOCK))
  const [flavours, setFlavours] = useState<Flavour[]>(() => (isBackendEnabled() ? [] : FLAVOURS))
  const [boxSizes, setBoxSizes] = useState<BoxSizeOption[]>(() => (isBackendEnabled() ? [] : BOX_SIZES))
  const [session, setSession] = useState<Session | null>(null)
  const [authReady, setAuthReady] = useState(!backendEnabled)

  // Kiosk countdowns tick in real time
  useEffect(() => {
    const timer = window.setInterval(() => {
      setOrders(prev =>
        prev.map(o =>
          o.status === 'pending' && o.secondsLeft
            ? { ...o, secondsLeft: Math.max(0, o.secondsLeft - 1) }
            : o,
        ),
      )
    }, 1000)
    return () => window.clearInterval(timer)
  }, [])

  // Staff session. Kiosk + pre-order remain public.
  useEffect(() => {
    if (!backendEnabled || !supabase) return
    void supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setAuthReady(true)
    })
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, next) => setSession(next))
    return () => subscription.unsubscribe()
  }, [backendEnabled])

  // Replace mock state with Supabase data, kept live by Realtime.
  useEffect(() => {
    if (!backendEnabled) return
    void fetchMenu().then(menu => {
      if (!menu) return
      setFlavours(menu.flavours)
      setStock(menu.stock)
      if (menu.boxes.length) setBoxSizes(menu.boxes)
    })
    if (!session) return
    void fetchOrders().then(setOrders)
    return subscribeOrders(() => {
      void fetchOrders().then(setOrders)
    })
  }, [backendEnabled, session])

  const nextOrderId = useMemo(() => orders.reduce((max, order) => Math.max(max, order.id), 0) + 1, [orders])

  const setStatus = useCallback((id: number, status: OrderStatus) => {
    setOrders(prev => prev.map(o => (o.id === id ? { ...o, status } : o)))
    void setOrderStatus(id, status)
  }, [])

  const addOrder = useCallback((order: Omit<Order, 'placedAt'>) => {
    setOrders(prev => [{ ...order, placedAt: 'just now' }, ...prev])
    void insertOrder(order)
  }, [])

  const placeKioskOrder = useCallback(
    (o: { id: number; name: string; email?: string; boxes: Box[]; total: number; note?: string }) =>
      addOrder({
        ...o,
        source: 'kiosk',
        status: 'pending',
        secondsLeft: 600,
      }),
    [addOrder],
  )

  const placePreorder = useCallback(
    (o: {
      id: number
      name: string
      email?: string
      boxes: Box[]
      total: number
      slot: string
      pickupDate: string
    }) => addOrder({ ...o, source: 'preorder', status: 'pending' }),
    [addOrder],
  )

  // Till "+10m": push a pending kiosk order's expiry out by ten minutes.
  const extendOrder = useCallback(
    (id: number) => {
      const order = orders.find(o => o.id === id)
      if (!order) return
      const next = (order.secondsLeft ?? 0) + 600
      setOrders(prev => prev.map(o => (o.id === id ? { ...o, secondsLeft: next } : o)))
      void extendOrderExpiry(id, next)
    },
    [orders],
  )

  const updateFlavour = useCallback((flavour: Flavour) => {
    setFlavours(prev => prev.map(item => (item.id === flavour.id ? flavour : item)))
    void saveFlavour(flavour)
  }, [])

  const addFlavour = useCallback((flavour: Flavour, qty: number) => {
    setFlavours(prev => [...prev, flavour])
    setStock(prev => ({ ...prev, [flavour.id]: { qty, isOut: qty === 0 } }))
    void insertFlavour(flavour, qty)
  }, [])

  const changeBox = useCallback((id: BoxSizeOption['id'], price: number, active: boolean) => {
    setBoxSizes(prev => prev.map(box => (box.id === id ? { ...box, priceFrom: price, active } : box)))
    void saveBoxSize(id, price, active)
  }, [])

  const changeStock = useCallback((id: string, qty: number) => {
    setStock(prev => ({ ...prev, [id]: { qty, isOut: qty === 0 } }))
    void saveStock(id, qty, qty === 0)
  }, [])

  const toggleOut = useCallback(
    (id: string) => {
      const current = stock[id] ?? { qty: 0, isOut: false }
      const isOut = !current.isOut
      const next = { qty: isOut ? 0 : Math.max(current.qty, 6), isOut }
      setStock(prev => ({ ...prev, [id]: next }))
      void saveStock(id, next.qty, isOut)
    },
    [stock],
  )

  const saveEmail = useCallback((orderIds: number[], email: string, name: string, previousEmail?: string) => {
    const next = email.trim()
    setOrders(prev => prev.map(o => (orderIds.includes(o.id) ? { ...o, email: next } : o)))
    void saveCustomerEmail(orderIds, next, name, previousEmail)
  }, [])

  const updateOrder = useCallback(
    (id: number, patch: { name: string; email?: string; note?: string; boxes: Box[]; total: number }) => {
      setOrders(prev =>
        prev.map(o =>
          o.id === id
            ? { ...o, name: patch.name, email: patch.email, note: patch.note, boxes: patch.boxes, total: patch.total }
            : o,
        ),
      )
      void updateOrderMeta(id, { name: patch.name, email: patch.email, note: patch.note, total: patch.total })
    },
    [],
  )

  const noNav = true
  const needsLogin = backendEnabled && authReady && STAFF_APPS.includes(app) && !session

  return (
    <>
      <DevJump />

      {needsLogin && <StaffLogin variant={app === 'admin' ? 'admin' : 'staff'} />}
      {!needsLogin && app === 'kiosk' && (
        <KioskScreen stock={stock} flavours={flavours} boxSizes={boxSizes} orders={orders} nextOrderId={nextOrderId} onPlaceOrder={placeKioskOrder} />
      )}
      {!needsLogin && app === 'till' && (
        <TillScreen
          orders={orders}
          stock={stock}
          nextOrderId={nextOrderId}
          noNav={noNav}
          onSetStatus={setStatus}
          onAddOrder={addOrder}
          onUpdateOrder={updateOrder}
          onExtendTime={extendOrder}
          flavours={flavours}
          boxSizes={boxSizes}
        />
      )}
      {!needsLogin && app === 'kitchen' && (
        <KitchenScreen orders={orders} flavours={flavours} onSetStatus={setStatus} />
      )}
      {!needsLogin && app === 'preorder' && (
        <PreOrderScreen
          stock={stock}
          flavours={flavours}
          boxSizes={boxSizes}
          nextOrderId={nextOrderId}
          onPlacePreorder={placePreorder}
        />
      )}
      {!needsLogin && app === 'admin' && (
        <AdminScreen
          orders={orders}
          stock={stock}
          flavours={flavours}
          boxSizes={boxSizes}
          noNav={noNav}
          useMock={!backendEnabled}
          onSetStatus={setStatus}
          onStockChange={changeStock}
          onToggleOut={toggleOut}
          onSaveCustomerEmail={saveEmail}
          onSaveFlavour={updateFlavour}
          onAddFlavour={addFlavour}
          onBoxChange={changeBox}
        />
      )}
    </>
  )
}
