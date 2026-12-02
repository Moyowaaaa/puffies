import { useEffect, useMemo, useState } from 'react'
import BoxBuilder, { OrderBoxCard } from '../components/BoxBuilder'
import PuffiesMark from '../components/PuffiesMark'
import { buildCollectionSlots, formatClock, localDateString, readShopSettings } from '../lib/shopSettings'
import { calcBoxPrice } from '../lib/pricing'
import type { Box, BoxSize, BoxSizeOption, Flavour, StockMap } from '../types'

const PIPS = ['Build a box', 'Pick flavours', 'Order summary', 'Date & Time', 'Checkout']

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function shiftClock(time: string, minutes: number) {
  const match = time.trim().match(/^(\d{1,2}):(\d{2})\s*(am|pm)$/i)
  if (!match) return time
  let hours = Number(match[1])
  const mins = Number(match[2])
  const ap = match[3].toLowerCase()
  if (ap === 'pm' && hours < 12) hours += 12
  if (ap === 'am' && hours === 12) hours = 0
  const total = hours * 60 + mins + minutes
  const nextHours = Math.floor(total / 60) % 24
  const nextMins = total % 60
  const nextAp = nextHours >= 12 ? 'pm' : 'am'
  const hour = nextHours % 12 || 12
  return `${hour}:${String(nextMins).padStart(2, '0')}${nextAp}`
}

function money(amount: number) {
  return `£${Number.isInteger(amount) ? `${amount}.00` : amount.toFixed(2)}`
}

interface DateChip {
  value: string
  label: string
  sub: string
}

function buildDates(startDate: string, endDate: string, endedOn: string | null): DateChip[] {
  const now = new Date()
  const chips: DateChip[] = []
  for (let i = 0; chips.length < 5 && i < 21; i++) {
    const d = new Date(now)
    d.setDate(now.getDate() + i)
    const value = localDateString(d)
    if (value < startDate || value > endDate) continue
    if (endedOn && value <= endedOn) continue
    chips.push({
      value,
      label: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : DAYS[d.getDay()],
      sub: `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`,
    })
  }
  return chips
}

interface Props {
  stock: StockMap
  flavours: Flavour[]
  boxSizes: BoxSizeOption[]
  nextOrderId: number
  onPlacePreorder: (order: { id: number; name: string; email?: string; boxes: Box[]; total: number; slot: string; pickupDate: string }) => void
}

export default function PreOrderScreen({ stock, flavours, boxSizes, nextOrderId, onPlacePreorder }: Props) {
  const activeBoxes = boxSizes.filter(box => box.active)
  const shop = useMemo(() => readShopSettings(), [])
  const dates = useMemo(() => buildDates(shop.startDate, shop.endDate, shop.popupEndedOn), [shop])
  const timeSlots = useMemo(() => buildCollectionSlots(shop), [shop])
  const [step, setStep] = useState(0)
  const [date, setDate] = useState<string>(dates[0]?.value ?? '')
  const [dateLabel, setDateLabel] = useState<string>(dates[0]?.label ?? '')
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
  const boxPrice = calcBoxPrice(activeSize, slots, flavours)
  const total = boxes.reduce((s, b) => s + b.price, 0)

  // Wireframe: confirmed screen counts down 7s before "redirecting to payment".
  useEffect(() => {
    if (!placed) return
    const t = window.setInterval(() => setCountdown(c => Math.max(0, c - 1)), 1000)
    return () => window.clearInterval(t)
  }, [placed])

  useEffect(() => {
    document.querySelector('.po-pip.active')?.scrollIntoView({ inline: 'center', block: 'nearest' })
  }, [step, placed])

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
      pickupDate: date,
    })
    setCountdown(7)
    setPlaced({ id: `PO-${String(id).padStart(4, '0')}`, total })
  }

  const fromPrice = activeBoxes.find(box => box.id === size)?.priceFrom ?? 0
  const shown = step <= 1 ? (size ? (filled ? boxPrice : fromPrice) : 0) : total
  const slotEnd = slot ? shiftClock(slot, shop.slotInterval) : ''
  const canNext =
    step === 0
      ? Boolean(size)
      : step === 1
        ? filled === slotCount
        : step === 2
          ? boxes.length > 0
          : step === 3
            ? Boolean(date && slot)
            : Boolean(name.trim() && email.trim())

  const barSub = () => {
    if (step === 0) {
      if (!size) return 'Choose your box size'
      return size === 'small' ? 'Small box · 4 puffies' : 'Large box · 8 puffies'
    }
    if (step === 1) return filled === slotCount ? 'Box full — tap Next!' : `${filled} of ${slotCount} slots filled`
    if (step === 2) return 'Review, then pick a date'
    if (step === 3) return slot && slotEnd ? `${slot} – ${slotEnd}` : 'Select a date & time'
    return 'Almost there!'
  }

  const goNext = () => {
    if (!canNext) return
    if (step === 0) setStep(1)
    else if (step === 1) addBox()
    else if (step === 2) setStep(3)
    else if (step === 3) setStep(4)
    else confirm()
  }

  return (
    <div className="page">
      <div className="site-hero">
        <div style={{ marginBottom: 8, color: 'white' }}>
          <PuffiesMark width={60} height={45} />
        </div>
      </div>

      <div className="po-progress">
        <div className="po-progress-inner">
          {PIPS.map((label, i) => (
            <div key={label} className={`po-pip${placed || i < step ? ' done' : ''}${!placed && i === step ? ' active' : ''}`}>
              {label}
            </div>
          ))}
        </div>
      </div>

      {placed ? (
        <div style={{ background: 'var(--cream)', minHeight: '100dvh' }}>
          <div style={{ maxWidth: 850, margin: '0 auto', padding: '40px 24px', textAlign: 'center' }}>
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
                type="button"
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
              >
                Pay now · {money(placed.total)}
              </button>
            </div>
            <div style={{ fontSize: 13, color: '#9a9488' }}>
              Redirecting to payment in <span style={{ fontWeight: 700, color: '#1a1a2e' }}>{countdown}</span>s — or tap the
              button above
            </div>
          </div>
        </div>
      ) : (
        <>
          <div style={{ paddingBottom: 100, background: 'var(--cream)' }}>
            <div style={{ maxWidth: 850, margin: '0 auto' }}>
              {step === 0 && (
                <>
                  <div style={{ padding: '20px 16px 12px' }}>
                    <div style={{ fontFamily: 'Poppins', fontSize: 20, fontWeight: 700, color: 'var(--fg)', marginBottom: 4 }}>
                      Build a box
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--fg2)' }}>
                      Sweet, savoury or mix it up — how many puffies do you want?
                    </div>
                  </div>
                  <div className="box-sizes">
                    {activeBoxes.map(b => (
                      <button
                        key={b.id}
                        type="button"
                        className={`box-opt${size === b.id ? ' selected' : ''}`}
                        onClick={() => chooseSize(b.id)}
                      >
                        <div className="box-opt-emoji">{b.emoji}</div>
                        <div className="box-opt-name">{b.name}</div>
                        <div className="box-opt-desc">{b.desc}</div>
                        <div className="box-opt-price">from {money(b.priceFrom)}</div>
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
                      flavours={flavours}
                      stock={stock}
                      mode="pre"
                      variant="site"
                      showBanner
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
                <div style={{ padding: '20px 16px 0' }}>
                  <div style={{ fontFamily: 'Poppins', fontSize: 20, fontWeight: 700, color: 'var(--fg)', marginBottom: 4 }}>
                    Order summary
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--fg2)', marginBottom: 20 }}>
                    Here&apos;s what you&apos;ve built — edit or remove, then continue.
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 12 }}>
                    {boxes.map((box, i) => (
                      <OrderBoxCard
                        key={i}
                        box={box}
                        flavours={flavours}
                        onEdit={() => editBox(i)}
                        onRemove={() => setBoxes(prev => prev.filter((_, j) => j !== i))}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    className="po-add"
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
                <div style={{ padding: '20px 16px 0' }}>
                  <div style={{ fontFamily: 'Poppins', fontSize: 20, fontWeight: 700, color: 'var(--fg)', marginBottom: 4 }}>
                    When do you want to collect?
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--fg2)', marginBottom: 16 }}>
                    {dates.length ? 'Choose a date up to 5 days ahead' : 'No collection dates in this popup'}
                  </div>
                  <div className="po-dates">
                    {dates.map(d => (
                      <button
                        key={d.value}
                        type="button"
                        className={`po-date${date === d.value ? ' selected' : ''}`}
                        onClick={() => {
                          setDate(d.value)
                          setDateLabel(d.label)
                          setSlot(null)
                        }}
                      >
                        <div>{d.label === 'Today' || d.label === 'Tomorrow' ? d.label : `${d.label},`}</div>
                        <div>{d.sub}</div>
                      </button>
                    ))}
                  </div>
                  {date && (
                    <div>
                      <div style={{ fontFamily: 'Poppins', fontSize: 20, fontWeight: 700, color: 'var(--fg)', marginBottom: 4 }}>
                        Pick a collection time
                      </div>
                      <div style={{ fontSize: 13, color: 'var(--fg2)', marginBottom: 16 }}>
                        Slots from {formatClock(shop.openTime)} – {formatClock(shop.closeTime)} · {shop.slotInterval}-min windows
                      </div>
                      <div className="po-times">
                        {timeSlots.map(item => (
                          <button
                            key={item.time}
                            type="button"
                            className={`po-time${slot === item.time ? ' selected' : ''}`}
                            disabled={item.spotsLeft === 0}
                            onClick={() => setSlot(item.time)}
                          >
                            {item.time}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {step === 4 && (
                <div style={{ padding: '20px 16px 0' }}>
                  <div style={{ fontFamily: 'Poppins', fontSize: 20, fontWeight: 700, color: 'var(--fg)', marginBottom: 4 }}>
                    Checkout
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--fg2)', marginBottom: 20 }}>
                    Check everything looks right, then confirm and pay.
                  </div>
                  <div className="po-stripe">
                    💳 You will be redirected to pay securely via Stripe. Bring your order ID to the pop-up to collect.
                  </div>
                  <div className="po-review">
                    <div className="po-kicker po-kicker-order">Your order</div>
                    <div className="po-review-box">
                      {boxes.map((box, i) => {
                        const counts = new Map<string, number>()
                        for (const id of box.slots) {
                          if (!id) continue
                          counts.set(id, (counts.get(id) ?? 0) + 1)
                        }
                        return (
                          <div key={i} className="po-review-group">
                            {[...counts].map(([id, qty]) => {
                              const flavour = flavours.find(item => item.id === id)
                              return (
                                <div key={id} className="po-review-line">
                                  {qty}× {flavour?.emoji} {flavour?.name}
                                </div>
                              )
                            })}
                            <div className="po-review-size">Box of {box.size === 'small' ? 4 : 8}</div>
                          </div>
                        )
                      })}
                    </div>
                    <div className="po-review-rule" />
                    <div className="po-kicker">Collection details</div>
                    <div className="po-review-slot">
                      <div>{dateLabel}</div>
                      <div className="po-review-time">
                        {slot} – {slotEnd}
                      </div>
                    </div>
                  </div>
                  <div style={{ marginBottom: 14 }}>
                    <div className="po-field-label">Your name</div>
                    <input className="field-sm" placeholder="First name" value={name} onChange={e => setName(e.target.value)} />
                  </div>
                  <div style={{ marginBottom: 16 }}>
                    <div className="po-field-label">Email address</div>
                    <input
                      className="field-sm"
                      type="email"
                      placeholder="your@email.com"
                      value={email}
                      onChange={e => setEmail(e.target.value)}
                    />
                    <div style={{ fontSize: 11, color: '#9a9488', marginTop: 5 }}>
                      Every order earns a loyalty stamp · {shop.stampsToFree} stamps = free {shop.freeBox} box 🎉
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="bottom-bar">
            <div className="bottom-bar-inner">
              <div>
                <div className="bb-price">{money(shown)}</div>
                <div className="bb-sub">{barSub()}</div>
              </div>
              <div className="bar-actions">
                <button
                  type="button"
                  className="bb-back"
                  style={{ visibility: step === 0 ? 'hidden' : 'visible' }}
                  onClick={() => {
                    if (step === 1 && editing !== null) setStep(2)
                    else setStep(current => Math.max(0, current - 1))
                  }}
                >
                  ← Back
                </button>
                <button type="button" className="bb-cta" disabled={!canNext} onClick={goNext}>
                  {step === 4 ? 'Confirm & pay →' : 'Next →'}
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

