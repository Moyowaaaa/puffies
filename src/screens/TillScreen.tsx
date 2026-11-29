import { useMemo, useState } from 'react'
import BoxBuilder, { BoxTags } from '../components/BoxBuilder'
import { BOX_SIZES, CUSTOMERS, FLAVOURS } from '../data/mock'
import { boxTypeLabel, calcBoxPrice } from '../lib/pricing'
import type { Box, BoxSize, Order, OrderStatus, StockMap } from '../types'

interface Props {
  orders: Order[]
  stock: StockMap
  nextOrderId: number
  noNav: boolean
  onSetStatus: (id: number, status: OrderStatus) => void
  onAddOrder: (order: Omit<Order, 'placedAt'>) => void
  onUpdateOrder: (id: number, patch: { name: string; email?: string; note?: string; boxes: Box[]; total: number }) => void
  onExtendTime: (id: number) => void
}

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, s % 60)).padStart(2, '0')}`

function QueueCard({ order, onSetStatus, onEdit, onExtend }: {
  order: Order
  onSetStatus: (id: number, status: OrderStatus) => void
  onEdit: (order: Order) => void
  onExtend: (id: number) => void
}) {
  const low = order.status === 'pending' && (order.secondsLeft ?? 0) < 120
  return (
    <div className={`queue-card${low ? ' urgent' : ''}`}>
      <div className="qc-top">
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
            <span className="qc-num">#{order.id}</span>
            {order.freeBox && <span className="free-badge">🎁 Free box</span>}
            <span className="qc-name">{order.name}</span>
          </div>
          {order.boxes.map((b, i) => (
            <div key={i}>
              {order.boxes.length > 1 && (
                <div className="label" style={{ fontSize: 10, marginTop: 6 }}>
                  Box {i + 1} · {boxTypeLabel(b.size, b.slots, FLAVOURS)}
                </div>
              )}
              {order.boxes.length === 1 && <div className="qc-type">{boxTypeLabel(b.size, b.slots, FLAVOURS)}</div>}
              <BoxTags slots={b.slots} flavours={FLAVOURS} />
            </div>
          ))}
          {order.note && <div className="qc-note">📝 {order.note}</div>}
        </div>
        <div style={{ flexShrink: 0 }}>
          {order.status === 'pending' && (
            <>
              <div className={`qc-timer${low ? ' low' : ''}`}>{fmt(order.secondsLeft ?? 0)}</div>
              {low && <div className="qc-timer-note" style={{ color: 'var(--danger)' }}>EXPIRING</div>}
            </>
          )}
          {order.status === 'in_queue' && <div className="qc-timer">{order.placedAt}</div>}
          {order.status === 'ready' && (
            <div className="qc-timer" style={{ color: 'var(--ok)' }}>
              Ready
            </div>
          )}
          {order.boxes.length > 1 && order.status !== 'pending' && (
            <div className="qc-timer-note">{order.boxes.length} boxes</div>
          )}
        </div>
      </div>
      <div className="qc-actions">
        {order.status === 'pending' && (
          <>
            <button className="btn-primary" onClick={() => onSetStatus(order.id, 'in_queue')}>
              Confirm payment · £{order.total}
            </button>
            <button className="btn-blue" onClick={() => onEdit(order)}>
              Edit
            </button>
            <button className="btn-ghost" onClick={() => onExtend(order.id)}>
              +10m
            </button>
          </>
        )}
        {order.status === 'in_queue' && (
          <button className="btn-green" onClick={() => onSetStatus(order.id, 'ready')}>
            Mark ready
          </button>
        )}
        {order.status === 'ready' && (
          <button className="btn-blue" style={{ flex: 1 }} onClick={() => onSetStatus(order.id, 'collected')}>
            Mark collected
          </button>
        )}
      </div>
    </div>
  )
}

type Tab = 'queue' | 'neworder'
type NewStep = 'size' | 'flavours' | 'summary' | 'customer' | 'done'

export default function TillScreen({ orders, stock, nextOrderId, noNav, onSetStatus, onAddOrder, onUpdateOrder, onExtendTime }: Props) {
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
  const boxPrice = freeBoxBuilding ? 0 : calcBoxPrice(size, slots, FLAVOURS)
  const orderTotal = boxes.reduce((s, b) => s + b.price, 0)

  const loyaltyCustomer = CUSTOMERS.find(c => c.email && c.email.toLowerCase() === email.trim().toLowerCase())
  const loyaltyReady = Boolean(loyaltyCustomer?.freeBoxOwed)

  const chooseSize = (s: BoxSize) => {
    setSize(s)
    setSlots(Array(s === 'small' ? 4 : 8).fill(null))
    setSel(0)
    setStep('flavours')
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
        <div className="till-brand">puffies</div>
        <button className={`till-tab${tab === 'queue' ? ' active' : ''}`} onClick={() => setTab('queue')}>
          Live queue
        </button>
        <button
          className={`till-tab${tab === 'neworder' ? ' active' : ''}`}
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
          <div className="queue-col">
            <div className="queue-col-head">
              Awaiting payment
              <span className="count-badge red">{pending.length}</span>
            </div>
            <div className="queue-list">
              {pending.length === 0 && <div className="empty-col">No orders awaiting payment</div>}
              {pending.map(o => (
                <QueueCard key={o.id} order={o} onSetStatus={onSetStatus} onEdit={startEdit} onExtend={onExtendTime} />
              ))}
            </div>
          </div>

          <div className="queue-col">
            <div className="queue-col-head">
              In queue
              <span className="count-badge amber">{inQueue.length}</span>
            </div>
            <div className="queue-list">
              {inQueue.length === 0 && <div className="empty-col">Kitchen is clear</div>}
              {inQueue.map(o => (
                <QueueCard key={o.id} order={o} onSetStatus={onSetStatus} onEdit={startEdit} onExtend={onExtendTime} />
              ))}
            </div>
          </div>

          <div className="queue-col">
            <div className="queue-col-head">
              Ready to collect
              <span className="count-badge green">{ready.length}</span>
            </div>
            <div className="queue-list">
              {ready.length === 0 && <div className="empty-col">Nothing ready yet</div>}
              {ready.map(o => (
                <QueueCard key={o.id} order={o} onSetStatus={onSetStatus} onEdit={startEdit} onExtend={onExtendTime} />
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="neworder">
          <div className="steps-wrap">
            <div className="steps">
              {['1. Box size', '2. Flavours', '3. Order summary', '4. Customer'].map((l, i) => (
                <div
                  key={l}
                  className={`step${i < ['size', 'flavours', 'summary', 'customer', 'done'].indexOf(step) ? ' done' : i === ['size', 'flavours', 'summary', 'customer', 'done'].indexOf(step) ? ' active' : ''}`}
                >
                  {l}
                </div>
              ))}
            </div>
          </div>

          <div className="content">
            {step === 'size' && (
              <div>
                <div className="h1" style={{ marginBottom: 12 }}>
                  Box size
                </div>
                <div className="box-sizes" style={{ padding: 0 }}>
                  {BOX_SIZES.map(b => (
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
                flavours={FLAVOURS}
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
                <div className="h1" style={{ marginBottom: 12 }}>
                  Order summary
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {boxes.map((b, i) => (
                    <div key={i} className="summary-card">
                      <div className="summary-head" style={{ marginBottom: 6 }}>
                        <div>
                          <div className="summary-title">
                            {b.size === 'small' ? 'Small Box' : 'Large Box'}
                            {b.free && <span className="free-badge" style={{ marginLeft: 8 }}>Free</span>}
                          </div>
                        </div>
                        <div className="summary-price">£{b.price}</div>
                      </div>
                      <BoxTags slots={b.slots} flavours={FLAVOURS} />
                      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                        <button
                          type="button"
                          className="btn-blue"
                          style={{ padding: '7px 14px', fontSize: 13 }}
                          onClick={() => {
                            setSize(b.size)
                            setSlots([...b.slots])
                            setSel(0)
                            setEditingId(null)
                            setStep('flavours')
                          }}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn-ghost"
                          style={{ padding: '7px 14px', fontSize: 13 }}
                          onClick={() => setBoxes(prev => prev.filter((_, j) => j !== i))}
                        >
                          Remove
                        </button>
                      </div>
                    </div>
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
                          <BoxTags slots={b.slots} flavours={FLAVOURS} />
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
                <div className="h1" style={{ marginBottom: 12 }}>
                  Customer details
                </div>
                <label className="field-label" htmlFor="till-name">
                  Name
                </label>
                <input
                  id="till-name"
                  className="field"
                  placeholder="Customer name"
                  value={name}
                  onChange={e => setName(e.target.value)}
                />
                <div style={{ height: 12 }} />
                <label className="field-label" htmlFor="till-email">
                  Email (optional · loyalty)
                </label>
                <input
                  id="till-email"
                  className="field"
                  type="email"
                  placeholder="you@email.com"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                />
                <div style={{ fontSize: 12, color: 'var(--fg2)', marginTop: 8 }}>
                  5 orders = free small box 🎁 &nbsp;Stamps carry across all pop-ups
                </div>
                {loyaltyCustomer && (
                  <div className="loyalty-bar" style={{ margin: '12px 0 0', background: 'white', border: '1px solid var(--cream3)' }}>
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
                  <div style={{ background: 'var(--blue)', borderRadius: 14, padding: '16px 18px', marginTop: 12 }}>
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
                <label className="field-label" htmlFor="till-note">
                  Notes (optional)
                </label>
                <input
                  id="till-note"
                  className="field"
                  placeholder="Allergies, extra sauce…"
                  value={note}
                  onChange={e => setNote(e.target.value)}
                />
              </div>
            )}

            {step === 'done' && (
              <div style={{ textAlign: 'center', paddingTop: 24 }}>
                <div style={{ fontSize: 52, marginBottom: 8 }}>✅</div>
                <div className="h1">Order sent to kitchen!</div>
                <div className="label" style={{ marginTop: 8, marginBottom: 4 }}>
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
                <div style={{ color: 'var(--fg2)', fontSize: 13, marginBottom: 20 }}>
                  Customer pays now · collect when ready 🍡
                </div>
                <button className="btn-blue" style={{ width: '100%' }} onClick={resetNewOrder}>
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
                      Add box →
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
