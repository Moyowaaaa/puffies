import { useEffect, useMemo, useState } from 'react'
import BoxBuilder, { BoxTags } from '../components/BoxBuilder'
import { BOX_SIZES, FLAVOURS, TIME_SLOTS } from '../data/mock'
import { calcBoxPrice, maxFlavoursFor } from '../lib/pricing'
import type { Box, BoxSize, StockMap } from '../types'

const PIPS = ['Build a box', 'Pick flavours', 'Order summary', 'Date & Time', 'Checkout']

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

interface DateChip {
  value: string
  label: string
  sub: string
}

function buildDates(): DateChip[] {
  const now = new Date()
  return Array.from({ length: 5 }).map((_, i) => {
    const d = new Date(now)
    d.setDate(now.getDate() + i)
    return {
      value: d.toISOString().slice(0, 10),
      label: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : DAYS[d.getDay()],
      sub: `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`,
    }
  })
}

interface Props {
  stock: StockMap
  nextOrderId: number
  onPlacePreorder: (order: { id: number; name: string; email?: string; boxes: Box[]; total: number; slot: string; pickupDate: string }) => void
}

export default function PreOrderScreen({ stock, nextOrderId, onPlacePreorder }: Props) {
  const dates = useMemo(() => buildDates(), [])
  const [step, setStep] = useState(0)
  const [date, setDate] = useState<string>(dates[0].value)
  const [dateLabel, setDateLabel] = useState<string>(dates[0].label)
  const [slot, setSlot] = useState<string | null>(null)
  const [size, setSize] = useState<BoxSize | null>(null)
  const [slots, setSlots] = useState<Array<string | null>>([])
  const [sel, setSel] = useState(0)
  const [boxes, setBoxes] = useState<Box[]>([])
  const [editing, setEditing] = useState<number | null>(null)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [placed, setPlaced] = useState<{ id: string; total: number } | null>(null)
  const [countdown, setCountdown] = useState(7)

  const activeSize: BoxSize = size ?? 'small'
  const slotCount = activeSize === 'small' ? 4 : 8
  const filled = slots.filter(Boolean).length
  const boxPrice = calcBoxPrice(activeSize, slots, FLAVOURS)
  const total = boxes.reduce((s, b) => s + b.price, 0)

  // Wireframe: confirmed screen counts down 7s before "redirecting to payment".
  useEffect(() => {
    if (!placed) return
    const t = window.setInterval(() => setCountdown(c => Math.max(0, c - 1)), 1000)
    return () => window.clearInterval(t)
  }, [placed])

  const chooseSize = (s: BoxSize) => {
    setSize(s)
    setSlots(Array(s === 'small' ? 4 : 8).fill(null))
    setSel(0)
    setStep(1)
  }

  const pick = (id: string) => {
    const next = [...slots]
    next[sel] = id
    setSlots(next)
    const after = next.findIndex((x, i) => i > sel && !x)
    const any = next.findIndex(x => !x)
    setSel(after !== -1 ? after : any !== -1 ? any : sel)
  }

  const addBox = () => {
    const box: Box = { size: activeSize, slots: [...slots], price: boxPrice }
    setBoxes(prev => {
      if (editing !== null) {
        const next = [...prev]
        next[editing] = box
        return next
      }
      return [...prev, box]
    })
    setEditing(null)
    setStep(2)
  }

  const editBox = (i: number) => {
    const b = boxes[i]
    setSize(b.size)
    setSlots([...b.slots])
    setSel(0)
    setEditing(i)
    setStep(1)
  }

  const confirm = () => {
    if (!slot || boxes.length === 0) return
    const id = nextOrderId
    onPlacePreorder({
      id,
      name: name.trim() || 'Pre-order',
      email: email.trim() || undefined,
      boxes,
      total,
      slot,
      pickupDate: dateLabel,
    })
    setCountdown(7)
    setPlaced({ id: `PO-${String(id).padStart(4, '0')}`, total })
  }

  const reset = () => {
    setStep(0)
    setDate(dates[0].value)
    setDateLabel(dates[0].label)
    setSlot(null)
    setSize(null)
    setSlots([])
    setBoxes([])
    setEditing(null)
    setName('')
    setEmail('')
    setPlaced(null)
  }

  if (placed) {
    return (
      <div className="page">
        <div className="wrap" style={{ padding: '40px 24px', textAlign: 'center', maxWidth: 850 }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>🍩</div>
          <div style={{ fontFamily: 'Poppins', fontSize: 22, fontWeight: 700, color: '#1a1a2e', marginBottom: 8 }}>
            Order confirmed!
          </div>
          <div style={{ fontSize: 14, color: '#9a9488', marginBottom: 28 }}>
            Show this order ID when you collect. Payment is made via Stripe.
          </div>
          <div
            style={{
              background: '#1A4FA0',
              borderRadius: 16,
              padding: '20px 24px',
              marginBottom: 20,
              display: 'inline-block',
              minWidth: 220,
            }}
          >
            <div
              style={{
                fontFamily: 'Poppins',
                fontSize: 11,
                fontWeight: 700,
                color: 'rgba(255,255,255,.6)',
                textTransform: 'uppercase',
                letterSpacing: '.1em',
                marginBottom: 6,
              }}
            >
              Your order ID
            </div>
            <div style={{ fontFamily: 'Poppins', fontSize: 30, fontWeight: 700, color: 'white', letterSpacing: '.05em' }}>
              {placed.id}
            </div>
          </div>
          <div style={{ marginBottom: 12 }}>
            <button
              style={{
                background: '#1a1a2e',
                color: 'white',
                border: 'none',
                borderRadius: 14,
                padding: '14px 32px',
                fontFamily: 'Poppins',
                fontSize: 15,
                fontWeight: 700,
                cursor: 'pointer',
              }}
              onClick={reset}
            >
              Pay now · £{placed.total}
            </button>
          </div>
          <div style={{ fontSize: 13, color: '#9a9488', marginBottom: 24 }}>
            Redirecting to payment in{' '}
            <span style={{ fontWeight: 700, color: '#1a1a2e' }}>{countdown}</span>s — or tap the button above
          </div>
          <div>
            <button className="btn-ghost" onClick={reset}>
              Start a new pre-order
            </button>
          </div>
        </div>
      </div>
    )
  }

  const stepMeta = () => {
    if (step === 1) return `${slotCount - filled} more slot${slotCount - filled === 1 ? '' : 's'}`
    if (step === 3) return slot ? `${dateLabel} · ${slot}` : 'Select a date to continue'
    if (step === 4) return `${dateLabel} · ${slot ?? '—'}`
    return `${boxes.length} box${boxes.length === 1 ? '' : 'es'}`
  }

  return (
    <div className="page">
      <div className="site-hero">
        <div style={{ fontSize: 44, marginBottom: 6 }}>🍡</div>
        <h2>Pre-order Puffies</h2>
        <p>Pick a collection slot · ready when you are</p>
      </div>

      <div className="po-progress">
        {PIPS.map((l, i) => (
          <div key={l} className={`po-pip${i === step ? ' active' : i < step ? ' done' : ''}`}>
            {l}
          </div>
        ))}
      </div>

      <div className="wrap" style={{ padding: '16px 0 120px', maxWidth: 850 }}>
        {step === 0 && (
          <>
            <div style={{ padding: '4px 16px 12px' }}>
              <div style={{ fontFamily: 'Poppins', fontSize: 20, fontWeight: 700, color: 'var(--fg)', marginBottom: 4 }}>
                Build a box
              </div>
              <div style={{ fontSize: 13, color: 'var(--fg2)' }}>
                Sweet, savoury or mix it up — how many puffies do you want?
              </div>
            </div>
            <div className="box-sizes">
              {BOX_SIZES.map(b => (
                <button key={b.id} className="box-opt" onClick={() => chooseSize(b.id)}>
                  <div className="box-opt-emoji">{b.emoji}</div>
                  <div className="box-opt-name">{b.name}</div>
                  <div className="box-opt-desc">{b.desc}</div>
                  <div className="box-opt-price">from £{b.priceFrom}</div>
                </button>
              ))}
            </div>
          </>
        )}

        {step === 1 && (
          <div style={{ padding: '0 16px' }}>
            <BoxBuilder
              size={activeSize}
              slots={slots}
              selected={sel}
              flavours={FLAVOURS}
              stock={stock}
              mode="pre"
              onSelectSlot={setSel}
              onClearSlot={i => {
                setSlots(prev => prev.map((x, j) => (j === i ? null : x)))
                setSel(i)
              }}
              onPick={pick}
            />
          </div>
        )}

        {step === 2 && (
          <div style={{ padding: '0 16px' }}>
            <div style={{ fontFamily: 'Poppins', fontSize: 20, fontWeight: 700, color: 'var(--fg)', marginBottom: 4 }}>
              Order summary
            </div>
            <div style={{ fontSize: 13, color: 'var(--fg2)', marginBottom: 20 }}>
              Here&apos;s what you&apos;ve built — edit or remove, then continue.
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 12 }}>
              {boxes.map((b, i) => (
                <div className="summary-card" key={i}>
                  <div className="summary-head">
                    <div>
                      <div className="summary-title">
                        {b.size === 'small' ? 'Small Box' : 'Large Box'}
                      </div>
                      <div className="small">Up to {maxFlavoursFor(b.size)} flavours</div>
                    </div>
                    <div className="summary-price">£{b.price}</div>
                  </div>
                  <BoxTags slots={b.slots} flavours={FLAVOURS} />
                  <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                    <button className="btn-blue" style={{ padding: '7px 14px', fontSize: 13 }} onClick={() => editBox(i)}>
                      Edit
                    </button>
                    <button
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
              className="add-another"
              onClick={() => {
                setEditing(null)
                setSize(null)
                setSlots([])
                setStep(0)
              }}
            >
              <span style={{ fontSize: 18 }}>＋</span> Add another box
            </button>
          </div>
        )}

        {step === 3 && (
          <div style={{ padding: '0 16px' }}>
            <div style={{ fontFamily: 'Poppins', fontSize: 20, fontWeight: 700, color: 'var(--fg)', marginBottom: 4 }}>
              When do you want to collect?
            </div>
            <div style={{ fontSize: 13, color: 'var(--fg2)', marginBottom: 16 }}>Choose a date up to 5 days ahead</div>
            <div className="date-row" style={{ marginBottom: 28 }}>
              {dates.map(d => (
                <button
                  key={d.value}
                  className={`ts${date === d.value ? ' selected' : ''}`}
                  onClick={() => {
                    setDate(d.value)
                    setDateLabel(d.label)
                  }}
                >
                  <div className="ts-time">{d.label}</div>
                  <div className="ts-spots">{d.sub}</div>
                </button>
              ))}
            </div>

            <div style={{ fontFamily: 'Poppins', fontSize: 20, fontWeight: 700, color: 'var(--fg)', marginBottom: 4 }}>
              Pick a collection time
            </div>
            <div style={{ fontSize: 13, color: 'var(--fg2)', marginBottom: 16 }}>
              Slots from 11:00am – 6:00pm · 30-min windows
            </div>
            <div className="time-slots" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
              {TIME_SLOTS.map(s => (
                <button
                  key={s.time}
                  className={`ts${slot === s.time ? ' selected' : ''}${s.spotsLeft === 0 ? ' full' : ''}`}
                  disabled={s.spotsLeft === 0}
                  onClick={() => setSlot(s.time)}
                >
                  <div className="ts-time">{s.time}</div>
                  <div className="ts-spots">{s.spotsLeft === 0 ? 'Full' : `${s.spotsLeft} left`}</div>
                </button>
              ))}
            </div>
          </div>
        )}

        {step === 4 && (
          <div style={{ padding: '0 16px' }}>
            <div style={{ fontFamily: 'Poppins', fontSize: 20, fontWeight: 700, color: 'var(--fg)', marginBottom: 4 }}>
              Checkout
            </div>
            <div style={{ fontSize: 13, color: 'var(--fg2)', marginBottom: 20 }}>
              Check everything looks right, then confirm and pay.
            </div>
            <div
              style={{
                background: '#EEF3FA',
                borderLeft: '3px solid #1A4FA0',
                borderRadius: '0 10px 10px 0',
                padding: '12px 14px',
                marginBottom: 16,
                fontSize: 13,
                color: '#1A4FA0',
                fontWeight: 600,
              }}
            >
              💳 You will be redirected to pay securely via Stripe. Bring your order ID to the pop-up to collect.
            </div>
            <div style={{ background: '#f8f5ef', borderRadius: 14, padding: 16, marginBottom: 16 }}>
              <div
                style={{
                  fontFamily: 'Poppins',
                  fontSize: 11,
                  fontWeight: 700,
                  color: '#9a9488',
                  textTransform: 'uppercase',
                  letterSpacing: '.06em',
                  marginBottom: 10,
                }}
              >
                Your order
              </div>
              {boxes.map((b, i) => (
                <div key={i} style={{ marginBottom: 8, fontSize: 13, color: '#1a1a2e', lineHeight: 1.7 }}>
                  <strong>{b.size === 'small' ? 'Small Box' : 'Large Box'}</strong> · £{b.price}
                  <BoxTags slots={b.slots} flavours={FLAVOURS} />
                </div>
              ))}
              <div style={{ borderTop: '1px solid #ede8df', margin: '12px 0' }} />
              <div
                style={{
                  fontFamily: 'Poppins',
                  fontSize: 11,
                  fontWeight: 700,
                  color: '#9a9488',
                  textTransform: 'uppercase',
                  letterSpacing: '.06em',
                  marginBottom: 8,
                }}
              >
                Collection details
              </div>
              <div style={{ fontSize: 13, color: '#1a1a2e', lineHeight: 1.7 }}>
                {dateLabel} · {slot ?? '—'}
                <br />
                {boxes.length} box{boxes.length === 1 ? '' : 'es'} · Total £{total}
              </div>
            </div>

            <div style={{ marginBottom: 14 }}>
              <div
                style={{
                  fontFamily: 'Poppins',
                  fontSize: 11,
                  fontWeight: 700,
                  color: '#6b6456',
                  textTransform: 'uppercase',
                  letterSpacing: '.06em',
                  marginBottom: 8,
                }}
              >
                Your name
              </div>
              <input
                className="field-sm"
                placeholder="First name"
                style={{ width: '100%', boxSizing: 'border-box' }}
                value={name}
                onChange={e => setName(e.target.value)}
              />
            </div>
            <div style={{ marginBottom: 16 }}>
              <div
                style={{
                  fontFamily: 'Poppins',
                  fontSize: 11,
                  fontWeight: 700,
                  color: '#6b6456',
                  textTransform: 'uppercase',
                  letterSpacing: '.06em',
                  marginBottom: 8,
                }}
              >
                Email address
              </div>
              <input
                className="field-sm"
                type="email"
                placeholder="your@email.com"
                style={{ width: '100%', boxSizing: 'border-box' }}
                value={email}
                onChange={e => setEmail(e.target.value)}
              />
              <div style={{ fontSize: 11, color: '#9a9488', marginTop: 5 }}>
                Every order earns a loyalty stamp · 5 stamps = free small box 🎉
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="bottom-bar">
        <div className="bottom-bar-inner">
          <div>
            <div className="bb-price">£{step === 1 ? total + boxPrice : total}</div>
            <div className="bb-sub">{stepMeta()}</div>
          </div>
          <div className="bar-actions">
            {step > 0 && (
              <button
                className="bb-back"
                onClick={() => {
                  if (step === 1 && editing !== null) setStep(2)
                  else setStep(s => s - 1)
                }}
              >
                ← Back
              </button>
            )}
            {step === 0 && <span />}
            {step === 1 && (
              <button className="bb-cta" disabled={filled !== slotCount} onClick={addBox}>
                {editing !== null ? 'Save box →' : 'Add to order →'}
              </button>
            )}
            {step === 2 && (
              <button className="bb-cta" disabled={boxes.length === 0} onClick={() => setStep(3)}>
                Next →
              </button>
            )}
            {step === 3 && (
              <button className="bb-cta" disabled={!slot} onClick={() => setStep(4)}>
                Next →
              </button>
            )}
            {step === 4 && (
              <button className="bb-cta" disabled={!name.trim()} onClick={confirm}>
                Confirm · £{total}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
