import { useMemo, useState } from 'react'
import BoxBuilder, { OrderBoxCard } from '../components/BoxBuilder'
import { CUSTOMERS } from '../data/mock'
import { boxTypeLabel, calcBoxPrice, summariseBox } from '../lib/pricing'
import type { Box, BoxSize, BoxSizeOption, Flavour, Order, OrderStatus, StockMap } from '../types'

interface Props {
  orders: Order[]
  stock: StockMap
  flavours: Flavour[]
  boxSizes: BoxSizeOption[]
  nextOrderId: number
  noNav: boolean
  onSetStatus: (id: number, status: OrderStatus) => void
  onAddOrder: (order: Omit<Order, 'placedAt'>) => void
  onUpdateOrder: (id: number, patch: { name: string; email?: string; note?: string; boxes: Box[]; total: number }) => void
  onExtendTime: (id: number) => void
}

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, s % 60)).padStart(2, '0')}`

function minutesAgo(iso?: string) {
  if (!iso) return 'Just now'
  const time = Date.parse(iso)
  if (Number.isNaN(time)) return 'Just now'
  const minutes = Math.max(0, Math.floor((Date.now() - time) / 60000))
  if (minutes < 1) return 'Just now'
  return minutes === 1 ? '1 min ago' : `${minutes} mins ago`
}

function FlavourChips({ slots, flavours }: { slots: Array<string | null>; flavours: Flavour[] }) {
  const byId = new Map(flavours.map(flavour => [flavour.id, flavour]))
  return (
    <div className="till-chips">
      {summariseBox(slots).map(({ id, qty }) => {
        const flavour = byId.get(id)
        if (!flavour) return null
        return (
          <span className="till-chip" key={id}>
            <span className="qty">×{qty}</span>
            {flavour.name}
          </span>
        )
      })}
    </div>
  )
}

function QueueCard({ order, flavours, onSetStatus, onEdit, onExtend }: {
  order: Order
  flavours: Flavour[]
  onSetStatus: (id: number, status: OrderStatus) => void
  onEdit: (order: Order) => void
  onExtend: (id: number) => void
}) {
  const low = order.status === 'pending' && (order.secondsLeft ?? 0) < 120
  const preorder = order.source === 'preorder' && order.status === 'in_queue'
  const ready = order.status === 'ready'
  const slot = order.slot?.replace(/\s*slot$/i, '')
  return (
    <div className={`queue-card${low ? ' urgent' : ''}${preorder ? ' preorder' : ''}${ready ? ' ready' : ''}`}>
      {preorder && (
        <div className="pre-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
            <span className="pre-badge">⏰ Pre-order</span>
            {slot && <span className="pre-slot">{slot} slot</span>}
          </div>
          <span className="pre-pushed">Paid</span>
        </div>
      )}
      <div className="qc-top">
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              <span className="qc-num">#{order.id}</span>
              {order.freeBox && <span className="free-badge">🎁 Free box</span>}
            </span>
            <span className="qc-name">{order.name}</span>
          </div>
          {order.boxes.map((box, index) => (
            <div key={index}>
              {order.boxes.length > 1 ? (
                <div className="till-box-label">
                  Box {index + 1} · {boxTypeLabel(box.size, box.slots, flavours).replace(/ box$/i, '')}
                </div>
              ) : (
                <div className="qc-type">{boxTypeLabel(box.size, box.slots, flavours)}</div>
              )}
              <FlavourChips slots={box.slots} flavours={flavours} />
            </div>
          ))}
          {order.note && <div className="qc-note">📝 {order.note}</div>}
        </div>
        {order.status === 'pending' && (
          <div style={{ flexShrink: 0, textAlign: 'right' }}>
            <div className={`qc-timer${low ? ' low' : ''}`}>{fmt(order.secondsLeft ?? 0)}</div>
            {low && <div className="qc-timer-note" style={{ color: 'var(--danger)' }}>EXPIRING</div>}
            {!low && order.boxes.length > 1 && <div className="qc-timer-note">{order.boxes.length} boxes</div>}
          </div>
        )}
        {order.status === 'in_queue' && order.boxes.length > 1 && (
          <div className="qc-boxes">{order.boxes.length} boxes</div>
        )}
      </div>
      {order.status === 'pending' && (
        <div className="qc-actions">
          <button className="btn-primary" onClick={() => onSetStatus(order.id, 'in_queue')}>
            Confirm payment · £{order.total}
          </button>
          <button className="btn-blue" onClick={() => onEdit(order)}>
            Edit
          </button>
          <button className="btn-ghost" onClick={() => onExtend(order.id)}>
            +10m
          </button>
        </div>
      )}
      {order.status === 'in_queue' && (
        <div className="qc-foot">
          <div className="qc-ago">{minutesAgo(order.createdAt)}</div>
          <div className="qc-pill">In queue</div>
        </div>
      )}
      {ready && (
        <button type="button" className="btn-mark-collected" onClick={() => onSetStatus(order.id, 'collected')}>
          Mark collected ✓
        </button>
      )}
    </div>
  )
}

type Tab = 'queue' | 'neworder'
type NewStep = 'size' | 'flavours' | 'summary' | 'customer' | 'done'

export default function TillScreen({
  orders,
  stock,
  flavours,
  boxSizes,
  nextOrderId,
  noNav,
  onSetStatus,
  onAddOrder,
  onUpdateOrder,
  onExtendTime,
}: Props) {
  const activeBoxes = boxSizes.filter(box => box.active)
  const [tab, setTab] = useState<Tab>('queue')
  const [query, setQuery] = useState('')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [updated, setUpdated] = useState(false)

  // new-order state — wireframe order: Size → Flavours → Summary → Customer
  const [step, setStep] = useState<NewStep>('size')
  const [size, setSize] = useState<BoxSize>('small')
  const [slots, setSlots] = useState<Array<string | null>>([])
  const [sel, setSel] = useState(0)
  const [boxes, setBoxes] = useState<Box[]>([])
  const [freeBoxBuilding, setFreeBoxBuilding] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [note, setNote] = useState('')
  const [placed, setPlaced] = useState<number | null>(null)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return orders
    return orders.filter(o => o.name.toLowerCase().includes(q) || String(o.id).includes(q))
  }, [orders, query])

  const col = (status: OrderStatus) => filtered.filter(o => o.status === status)
  const pending = col('pending')
  const inQueue = col('in_queue')
  const ready = col('ready')

  const filled = slots.filter(Boolean).length
  const slotCount = size === 'small' ? 4 : 8
  const boxPrice = freeBoxBuilding ? 0 : calcBoxPrice(size, slots, flavours)
  const orderTotal = boxes.reduce((s, b) => s + b.price, 0)

  const loyaltyCustomer = CUSTOMERS.find(c => c.email && c.email.toLowerCase() === email.trim().toLowerCase())
  const loyaltyReady = Boolean(loyaltyCustomer?.freeBoxOwed)

  const chooseSize = (s: BoxSize) => {
    setSize(s)
    setSlots(Array(s === 'small' ? 4 : 8).fill(null))
    setSel(0)
  }

  const pick = (id: string) => {
    const next = [...slots]
    next[sel] = id
    setSlots(next)
    const after = next.findIndex((x, i) => i > sel && !x)
    const any = next.findIndex(x => !x)
    setSel(after !== -1 ? after : any !== -1 ? any : sel)
  }

  const resetNewOrder = () => {
    setStep('size')
    setSize('small')
    setSlots([])
    setBoxes([])
    setFreeBoxBuilding(false)
    setName('')
    setEmail('')
    setNote('')
    setPlaced(null)
    setEditingId(null)
  }

  // Wireframe behaviour: Edit loads the order into the new-order flow, saving shows "Order updated!".
  const startEdit = (o: Order) => {
    setEditingId(o.id)
    setBoxes(o.boxes.map(b => ({ ...b, slots: [...b.slots] })))
    setName(o.name)
    setEmail(o.email ?? '')
    setNote(o.note ?? '')
    setTab('neworder')
    setStep('customer')
  }

  // Wireframe "Add free small box": jump to the flavour picker for a £0 small box.
  const startFreeBox = () => {
    setFreeBoxBuilding(true)
    setSize('small')
    setSlots(Array(4).fill(null))
    setSel(0)
    setStep('flavours')
  }

  const confirmOrder = () => {
    if (editingId !== null) {
      onUpdateOrder(editingId, {
        name: name.trim() || 'Walk-in',
        email: email.trim() || undefined,
        note: note.trim() || undefined,
        boxes,
        total: orderTotal,
      })
      setUpdated(true)
      return
    }
    onAddOrder({
      id: nextOrderId,
      name: name.trim() || 'Walk-in',
      email: email.trim() || undefined,
      source: 'till',
      status: 'in_queue',
      total: orderTotal,
      boxes,
      note: note.trim() || undefined,
    })
    setPlaced(nextOrderId)
    setStep('done')
  }

  return (
    <div className={`till${noNav ? ' no-nav' : ''}`}>
      <div className="till-toolbar">
        <div className="till-brand">
          <img src="/icon-blue.png" alt="" width={36} height={25} style={{ display: 'block', height: 25, width: 'auto' }} />
        </div>
        <div className="spacer" />
        <button className={`till-tab${tab === 'queue' ? ' active' : ''}`} onClick={() => setTab('queue')}>
          Live queue
        </button>
        <button
          className={`till-tab${tab === 'neworder' ? ' active' : ' accent'}`}
          onClick={() => {
            setTab('neworder')
            if (step === 'done') resetNewOrder()
          }}
        >
          + New order
        </button>
        <div className="spacer" />
        <div className="till-search">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden>
            <circle cx="6" cy="6" r="4.5" stroke="#9a9488" strokeWidth="1.5" />
            <line x1="9.5" y1="9.5" x2="12.5" y2="12.5" stroke="#9a9488" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <input
            placeholder="Search orders…"
            value={query}
            onChange={e => setQuery(e.target.value)}
            aria-label="Search orders"
          />
        </div>
      </div>

      {tab === 'queue' ? (
        <div className="till-pane">
          <div className="queue-col pay">
            <div className="queue-col-head">
              Awaiting payment
              <span className="count-badge red">{pending.length}</span>
            </div>
            <div className="queue-list">
              {pending.length === 0 && <div className="empty-col">No orders awaiting payment</div>}
              {pending.map(o => (
                <QueueCard key={o.id} order={o} flavours={flavours} onSetStatus={onSetStatus} onEdit={startEdit} onExtend={onExtendTime} />
              ))}
            </div>
          </div>

          <div className="queue-col making">
            <div className="queue-col-head">
              In Queue
              <span className="count-badge blue">{inQueue.length}</span>
            </div>
            <div className="queue-list">
              {inQueue.length === 0 && <div className="empty-col">Kitchen is clear</div>}
              {inQueue.map(o => (
                <QueueCard key={o.id} order={o} flavours={flavours} onSetStatus={onSetStatus} onEdit={startEdit} onExtend={onExtendTime} />
              ))}
            </div>
          </div>

          <div className="queue-col ready">
            <div className="queue-col-head">
              Ready to collect
              <span className="count-badge ready">{ready.length}</span>
            </div>
            <div className="queue-list">
              {ready.length === 0 && (
                <div className="till-ready-empty">Orders land here when the kitchen marks them ready</div>
              )}
              {ready.map(o => (
                <QueueCard key={o.id} order={o} flavours={flavours} onSetStatus={onSetStatus} onEdit={startEdit} onExtend={onExtendTime} />
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="neworder">
          <div className="content">
            {step === 'size' && (
              <div className="till-size">
                <div className="box-sizes">
                  {activeBoxes.map(b => (
                    <button
                      key={b.id}
                      className={`box-opt${size === b.id && slots.length ? ' selected' : ''}`}
                      onClick={() => chooseSize(b.id)}
                    >
                      <div className="box-opt-emoji">{b.emoji}</div>
                      <div className="box-opt-name">{b.name}</div>
                      <div className="box-opt-desc">{b.desc}</div>
                      <div className="box-opt-price">from £{b.priceFrom}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {step === 'flavours' && (
              <BoxBuilder
                size={size}
                slots={slots}
                selected={sel}
                flavours={flavours}
                stock={stock}
                mode="till"
                onSelectSlot={setSel}
                onClearSlot={i => {
                  setSlots(prev => prev.map((x, j) => (j === i ? null : x)))
                  setSel(i)
                }}
                onPick={pick}
              />
            )}

            {step === 'summary' && (
              <div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {boxes.map((b, i) => (
                    <OrderBoxCard
                      key={i}
                      box={b}
                      flavours={flavours}
                      onEdit={() => {
                        setSize(b.size)
                        setSlots([...b.slots])
                        setSel(0)
                        setEditingId(null)
                        setStep('flavours')
                      }}
                      onRemove={() => setBoxes(prev => prev.filter((_, j) => j !== i))}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  className="add-another"
                  style={{ marginTop: 14 }}
                  onClick={() => {
                    setFreeBoxBuilding(false)
                    setStep('size')
                  }}
                >
                  + Add another box
                </button>
              </div>
            )}

            {step === 'customer' && (
              <div>
                {editingId !== null && (
                  <div style={{ marginBottom: 18 }}>
                    <div className="h1" style={{ marginBottom: 4 }}>
                      Editing #{editingId}
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--fg2)', marginBottom: 12 }}>
                      Change the boxes, add another, then save your changes.
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {boxes.map((b, i) => (
                        <div key={i} className="summary-card" style={{ padding: 12 }}>
                          <div className="summary-head" style={{ marginBottom: 6 }}>
                            <div className="summary-title" style={{ fontSize: 13 }}>
                              {b.size === 'small' ? 'Small Box' : 'Large Box'}
                            </div>
                            <button
                              type="button"
                              className="btn-ghost"
                              style={{ padding: '4px 10px', fontSize: 12 }}
                              onClick={() => setBoxes(prev => prev.filter((_, j) => j !== i))}
                            >
                              Remove
                            </button>
                          </div>
                          <FlavourChips slots={b.slots} flavours={flavours} />
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="add-another"
                      style={{ marginTop: 10 }}
                      onClick={() => {
                        setStep('size')
                      }}
                    >
                      + Add another box
                    </button>
                  </div>
                )}
                <div
                  style={{
                    maxWidth: 520,
                    margin: '8px auto 0',
                    padding: '24px 4px 8px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 24,
                  }}
                >
                <div>
                <label className="field-label" htmlFor="till-name" style={{ marginBottom: 10, fontSize: 14 }}>
                  Customer name
                </label>
                <input
                  id="till-name"
                  className="field"
                  placeholder="First name…"
                  value={name}
                  onChange={e => setName(e.target.value)}
                  style={{ height: 64, fontSize: 18, padding: '0 20px', borderRadius: 14 }}
                />
                </div>
                <div>
                <label className="field-label" htmlFor="till-email" style={{ marginBottom: 6, fontSize: 14 }}>
                  Email <span style={{ fontWeight: 400, color: 'var(--fg2)' }}>(optional · loyalty)</span>
                </label>
                <input
                  id="till-email"
                  className="field"
                  type="email"
                  placeholder="customer@email.com"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  style={{ height: 64, fontSize: 18, padding: '0 20px', borderRadius: 14, fontWeight: 400 }}
                />
                <div style={{ fontSize: 12, color: 'var(--fg2)', marginTop: 8 }}>
                  5 orders = free small box 🎁 &nbsp;Stamps carry across all pop-ups
                </div>
                </div>
                {loyaltyCustomer && (
                  <div className="loyalty-bar" style={{ margin: 0, background: 'white', border: '1px solid var(--cream3)' }}>
                    <div style={{ width: '100%' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                        <div style={{ fontFamily: 'Poppins', fontWeight: 700, fontSize: 14 }}>{loyaltyCustomer.name}</div>
                        <div className="small" style={{ fontSize: 12 }}>
                          {loyaltyCustomer.orders} stamps ·{' '}
                          {loyaltyReady
                            ? 'free box ready!'
                            : `${Math.max(0, 5 - loyaltyCustomer.orders)} more for a free box!`}
                        </div>
                      </div>
                      <div className="stamps">
                        {Array.from({ length: 5 }).map((_, i) => (
                          <div key={i} className={`stamp${loyaltyCustomer.orders > i ? ' filled' : ''}`}>
                            {loyaltyCustomer.orders > i ? '★' : ''}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
                {loyaltyReady && !freeBoxBuilding && (
                  <div style={{ background: 'var(--blue)', borderRadius: 14, padding: '16px 18px' }}>
                    <div style={{ fontFamily: 'Poppins', fontSize: 16, fontWeight: 700, color: 'var(--cream)', marginBottom: 4 }}>
                      🎉 Free small box unlocked!
                    </div>
                    <div style={{ fontSize: 13, color: 'rgba(245,240,224,.75)' }}>
                      This is {loyaltyCustomer?.name.split(' ')[0]}&apos;s 5th order. Add a free small sweet box to the order.
                    </div>
                    <button
                      type="button"
                      onClick={startFreeBox}
                      style={{
                        marginTop: 12,
                        background: 'var(--cream)',
                        color: 'var(--blue)',
                        borderRadius: 10,
                        padding: '9px 18px',
                        fontFamily: 'Poppins',
                        fontSize: 13,
                        fontWeight: 700,
                      }}
                    >
                      + Add free small box
                    </button>
                  </div>
                )}
                <div style={{ marginTop: 12 }}>
                  <label className="field-label" htmlFor="till-note" style={{ marginBottom: 6, fontSize: 14 }}>
                    Notes <span style={{ fontWeight: 400, color: 'var(--fg2)' }}>(optional · shows on queue & kitchen)</span>
                  </label>
                  <textarea
                    id="till-note"
                    placeholder="e.g. no jerk, swap for extra matcha…"
                    rows={3}
                    value={note}
                    onChange={e => setNote(e.target.value)}
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      background: 'white',
                      border: '1.5px solid var(--cream3)',
                      borderRadius: 14,
                      padding: '14px 16px',
                      fontFamily: 'Inter, sans-serif',
                      fontSize: 15,
                      color: 'var(--fg)',
                      resize: 'none',
                      outline: 'none',
                      lineHeight: 1.5,
                    }}
                  />
                </div>
                </div>
              </div>
            )}

            {step === 'done' && (
              <div style={{ textAlign: 'center', padding: '36px 24px' }}>
                <div style={{ fontSize: 52, marginBottom: 8 }}>✅</div>
                <div style={{ fontFamily: 'Poppins', fontSize: 21, fontWeight: 700, color: 'var(--fg)', marginBottom: 4 }}>
                  {name.trim() ? `Order sent — ${name.trim()}!` : 'Order sent to kitchen!'}
                </div>
                <div className="label" style={{ marginBottom: 4 }}>
                  Collection number
                </div>
                <div
                  style={{
                    fontFamily: 'Poppins',
                    fontSize: 68,
                    fontWeight: 700,
                    color: 'var(--blue)',
                    lineHeight: 1,
                    marginBottom: 10,
                  }}
                >
                  {placed}
                </div>
                <div style={{ color: 'var(--fg2)', fontSize: 13, marginBottom: 18 }}>
                  Customer pays now · collect when ready 🍡
                </div>
                <div className="till-done-card">
                  {boxes.map((box, index) => (
                    <div
                      key={index}
                      style={{
                        marginBottom: index < boxes.length - 1 ? 10 : 0,
                        paddingBottom: index < boxes.length - 1 ? 10 : 0,
                        borderBottom: index < boxes.length - 1 ? '1px solid var(--cream3)' : 'none',
                      }}
                    >
                      <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
                        {boxTypeLabel(box.size, box.slots, flavours)} · £{box.price}
                      </div>
                      <div className="tag-row" style={{ marginTop: 0 }}>
                        {(() => {
                          const counts = new Map<string, number>()
                          for (const id of box.slots) {
                            if (!id) continue
                            counts.set(id, (counts.get(id) ?? 0) + 1)
                          }
                          return [...counts].map(([id, qty]) => {
                            const flavour = flavours.find(item => item.id === id)
                            return (
                              <span key={id} className="order-tag">
                                <span className="qty">×{qty}</span>
                                {flavour?.name ?? 'Flavour'}
                              </span>
                            )
                          })
                        })()}
                      </div>
                    </div>
                  ))}
                  <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--cream3)', fontWeight: 700, fontSize: 14 }}>
                    Total: £{orderTotal}
                  </div>
                  {note.trim() && <div className="kitchen-note" style={{ marginTop: 10 }}>📝 {note.trim()}</div>}
                </div>
                <button
                  type="button"
                  onClick={resetNewOrder}
                  style={{
                    background: 'var(--blue)',
                    color: 'var(--cream)',
                    borderRadius: 11,
                    padding: '12px 28px',
                    fontFamily: 'Poppins',
                    fontSize: 14,
                    fontWeight: 700,
                    maxWidth: 380,
                    width: '100%',
                  }}
                >
                  New order
                </button>
              </div>
            )}
          </div>

          {step !== 'done' && (
            <div className="bottom-bar">
              <div className="bottom-bar-inner">
                <div>
                  <div className="bb-price">
                    £{step === 'size' ? orderTotal : step === 'flavours' ? (freeBoxBuilding ? 0 : orderTotal + boxPrice) : orderTotal}
                  </div>
                  <div className="bb-sub">
                    {step === 'flavours'
                      ? freeBoxBuilding
                        ? filled === slotCount
                          ? 'Free box complete ✓'
                          : `${slotCount - filled} more slot${slotCount - filled > 1 ? 's' : ''} to fill`
                        : filled === slotCount
                          ? 'Box complete ✓'
                          : `${slotCount - filled} more slot${slotCount - filled > 1 ? 's' : ''} to fill`
                      : `${boxes.length} box${boxes.length === 1 ? '' : 'es'}`}
                  </div>
                </div>
                <div className="bar-actions">
                  <button
                    className="bb-back"
                    onClick={() => {
                      if (step === 'size') resetNewOrder()
                      else if (step === 'flavours') {
                        setFreeBoxBuilding(false)
                        setStep(editingId !== null ? 'customer' : 'size')
                      } else if (step === 'summary') setStep('size')
                      else if (step === 'customer') setStep(editingId !== null ? 'size' : 'summary')
                    }}
                  >
                    ← Back
                  </button>
                  {step === 'size' && (
                    <button className="bb-cta" disabled={!slots.length} onClick={() => setStep('flavours')}>
                      Next →
                    </button>
                  )}
                  {step === 'flavours' && (
                    <button
                      className="bb-cta"
                      disabled={filled !== slotCount}
                      onClick={() => {
                        setBoxes(prev => [
                          ...prev,
                          { size, slots: [...slots], price: boxPrice, free: freeBoxBuilding || undefined },
                        ])
                        setFreeBoxBuilding(false)
                        setStep(editingId !== null ? 'customer' : 'summary')
                        setSlots(Array(size === 'small' ? 4 : 8).fill(null))
                        setSel(0)
                      }}
                    >
                      Add to order →
                    </button>
                  )}
                  {step === 'summary' && (
                    <button className="bb-cta" disabled={boxes.length === 0} onClick={() => setStep('customer')}>
                      Next →
                    </button>
                  )}
                  {step === 'customer' && (
                    <button className="bb-cta" disabled={boxes.length === 0} onClick={confirmOrder}>
                      {editingId !== null ? 'Save changes' : 'Confirm order'} · £{orderTotal}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {updated && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,.45)',
            zIndex: 300,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div
            style={{
              background: 'white',
              borderRadius: 20,
              padding: '28px 24px',
              margin: '0 24px',
              textAlign: 'center',
              maxWidth: 360,
              boxShadow: '0 8px 32px rgba(0,0,0,.18)',
            }}
          >
            <div style={{ fontSize: 40, marginBottom: 10 }}>✅</div>
            <div style={{ fontFamily: 'Poppins', fontSize: 18, fontWeight: 700, color: '#1a1a2e', marginBottom: 6 }}>
              Order updated!
            </div>
            <div style={{ fontSize: 13, color: '#6b6456', marginBottom: 20 }}>Changes saved to the queue.</div>
            <button
              className="btn-blue"
              style={{ width: '100%', padding: 12 }}
              onClick={() => {
                setUpdated(false)
                resetNewOrder()
                setTab('queue')
              }}
            >
              Back to live queue
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
