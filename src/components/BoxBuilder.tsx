import type { ReactNode } from 'react'
import type { Box, BoxSize, Flavour, StockMap } from '../types'
import { canPickFlavour, maxFlavoursFor, summariseBox } from '../lib/pricing'

interface Props {
  size: BoxSize
  slots: Array<string | null>
  selected: number
  flavours: Flavour[]
  stock: StockMap
  /** kiosk hides stock numbers, till shows them */
  mode: 'kiosk' | 'till' | 'pre'
  onSelectSlot: (index: number) => void
  onClearSlot: (index: number) => void
  onPick: (flavourId: string) => void
  showBanner?: boolean
  /** Pre-order site uses the wireframe split grids and copy. */
  variant?: 'default' | 'site'
}

export default function BoxBuilder({
  size,
  slots,
  selected,
  flavours,
  stock,
  mode,
  onSelectSlot,
  onClearSlot,
  onPick,
  showBanner = true,
  variant = 'default',
}: Props) {
  const slotCount = size === 'small' ? 4 : 8
  const filled = slots.filter(Boolean) as string[]
  const maxFlavours = maxFlavoursFor(size)
  const unique = new Set(filled)
  const slotsLeft = slotCount - filled.length

  const byId = new Map(flavours.map(f => [f.id, f]))
  const sweetSlots = filled.filter(id => byId.get(id)?.type === 'sweet').length
  const savSlots = filled.filter(id => byId.get(id)?.type === 'savoury').length
  const isCombo = sweetSlots > 0 && savSlots > 0
  const sweet = flavours.filter(f => f.type === 'sweet')
  const savoury = flavours.filter(f => f.type === 'savoury')

  const isSoldOut = (id: string) => stock[id]?.isOut || stock[id]?.qty === 0

  const renderCard = (f: Flavour) => {
    const count = slots.filter(x => x === f.id).length
    const inBox = count > 0
    const blocked = !inBox && !canPickFlavour(size, slots, flavours, f.id)
    const soldOut = isSoldOut(f.id)
    const stockQty = stock[f.id]?.qty ?? 0
    const lowStock = !soldOut && stockQty > 0 && stockQty <= 5

    const sub: ReactNode = soldOut ? (
      <span style={{ color: '#ef4444', fontWeight: 700, fontSize: 11 }}>SOLD OUT</span>
    ) : mode === 'kiosk' ? (
      <span>{f.note}</span>
    ) : lowStock ? (
      <span style={{ color: '#f59e0b', fontWeight: 700, fontSize: 11 }}>Only {stockQty} left</span>
    ) : (
      <span>{mode === 'pre' ? f.note : `${stockQty} left`}</span>
    )

    return (
      <button
        key={f.id}
        type="button"
        className={`f-card${inBox ? ' selected' : ''}${soldOut ? ' sold-out' : ''}${blocked ? ' greyed' : ''}`}
        style={{ borderColor: inBox ? f.hex : undefined }}
        disabled={soldOut || blocked}
        onClick={() => onPick(f.id)}
        aria-label={`${f.name}${inBox ? `, ${count} in box` : ''}`}
      >
        <div className="f-card-swatch" style={f.photo ? undefined : { background: `${f.hex}20` }}>
          {f.photo ? <img src={f.photo} alt="" /> : <span>{f.emoji}</span>}
          {inBox && (
            <div className="f-card-qty" style={{ color: f.hex }}>
              ×{count}
            </div>
          )}
        </div>
        <div className="f-card-body">
          <div className="f-card-name">{f.name}</div>
          {sub && <div className="f-card-note">{sub}</div>}
        </div>
        {soldOut && <div className="f-sold-label">Sold out</div>}
      </button>
    )
  }

  return (
    <div>
      {showBanner && (
        <div className={`status-banner${slotsLeft === 0 ? ' full' : ''}`}>
          {slotsLeft === 0 ? (
            <>
              <div className="box-full-emoji" aria-hidden>
                🎉
              </div>
              <div>
                <div style={{ fontFamily: 'Poppins', fontSize: 17, fontWeight: 700, color: '#fff' }}>Box full!</div>
                <div style={{ fontSize: 12, color: 'rgba(255,255,255,.8)', marginTop: 4 }}>
                  {variant === 'site' ? 'Tap Next to continue.' : 'Tap any slot to swap a flavour.'}
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="stat">
                <div className="stat-num">{slotsLeft}</div>
                <div className="stat-label">{slotsLeft === 1 ? 'puffy' : 'puffies'} left</div>
              </div>
              <div className="divider-v" />
              <div className="stat">
                <div className="stat-num">{maxFlavours - unique.size}</div>
                <div className="stat-label">flavour{maxFlavours - unique.size === 1 ? '' : 's'} left</div>
              </div>
              <div className="divider-v" />
              <div style={{ paddingLeft: 18 }}>
                <div style={{ fontFamily: 'Poppins', fontSize: 13, fontWeight: 500, color: 'var(--blue)' }}>
                  Up to <strong>{maxFlavours} flavours</strong>
                </div>
                <div style={{ fontSize: 12, color: 'var(--fg2)', marginTop: 3 }}>
                  {isCombo ? 'Combo box · half sweet, half savoury' : 'Sweet, savoury or mix it up.'}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      <div className="bb-label">Your box — tap a flavour to fill each slot</div>
      <div
        className="bb-slots"
        style={{
          gridTemplateColumns: `repeat(${slotCount}, minmax(0, calc((100% - 56px) / 8)))`,
          justifyContent: 'start',
        }}
      >
        {slots.map((slotId, i) => {
          const f = slotId ? byId.get(slotId) : undefined
          const active = selected === i
          if (f) {
            return (
              <div
                key={i}
                className={`bb-slot filled${active ? ' active' : ''}`}
                style={{ borderColor: f.hex }}
                onClick={() => onSelectSlot(i)}
                role="button"
                tabIndex={0}
              >
                <span style={{ fontSize: 22 }}>{f.emoji}</span>
                <div className="bb-slot-name" style={{ color: f.hex }}>
                  {f.name.split(' ')[0]}
                </div>
                <button
                  className="bb-remove"
                  onClick={e => {
                    e.stopPropagation()
                    onClearSlot(i)
                  }}
                  aria-label={`Remove ${f.name} from slot ${i + 1}`}
                >
                  ×
                </button>
              </div>
            )
          }
          return (
            <div
              key={i}
              className={`bb-slot${active ? ' active' : ''}`}
              onClick={() => onSelectSlot(i)}
              role="button"
              tabIndex={0}
            >
              <span className="bb-slot-empty">+</span>
            </div>
          )
        })}
      </div>
      <div style={{ fontSize: 11, color: 'var(--fg2)', marginBottom: 14 }}>
        {variant === 'site'
          ? 'Tap the same flavour to add more · tap × to remove'
          : 'Tap the same flavour multiple times to add more · tap × on a slot to remove'}
      </div>

      {variant === 'site' ? (
        <>
          <div className="label" style={{ marginBottom: 10 }}>
            Sweet
          </div>
          <div className="po-flavour-grid">{sweet.map(renderCard)}</div>
          <div className="label" style={{ marginBottom: 10 }}>
            Savoury
          </div>
          <div className="po-flavour-grid">{savoury.map(renderCard)}</div>
        </>
      ) : (
        <>
          <div className="label" style={{ marginBottom: 10 }}>
            Pick your flavours
          </div>
          <div className="flavour-grid cols-6">
            <div className="flavour-section">🍰 Sweet</div>
            {sweet.map(renderCard)}
            <div className="flavour-section divide">🥩 Savoury</div>
            {savoury.map(renderCard)}
          </div>
        </>
      )}
    </div>
  )
}

export function OrderBoxCard({
  box,
  flavours,
  onEdit,
  onRemove,
}: {
  box: Box
  flavours: Flavour[]
  onEdit?: () => void
  onRemove: () => void
}) {
  const counts = new Map<string, number>()
  for (const id of box.slots) {
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  const kinds = new Set([...counts.keys()].map(id => flavours.find(flavour => flavour.id === id)?.type))
  const kind = kinds.size > 1 ? 'combo' : kinds.has('savoury') ? 'savoury' : 'sweet'
  const title = `${box.size === 'small' ? 'Small' : 'Large'} ${kind} box${box.free ? ' 🎁' : ''}`
  const price = box.free
    ? 'FREE'
    : `£${Number.isInteger(box.price) ? `${box.price}.00` : box.price.toFixed(2)}`
  return (
    <div className="po-summary">
      <div className="po-summary-head">
        <div>
          <div className="po-summary-title">{title}</div>
          <div className="po-summary-meta">{box.size === 'small' ? '4 puffies' : '8 puffies'}</div>
          <div className={`po-summary-price${box.free ? ' free' : ''}`}>{price}</div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
          {onEdit && (
            <button type="button" className="po-edit" onClick={onEdit}>
              Edit
            </button>
          )}
          <button type="button" className="po-remove" onClick={onRemove}>
            Remove
          </button>
        </div>
      </div>
      <div className="po-flavour-pills">
        {[...counts].map(([id, qty]) => {
          const flavour = flavours.find(item => item.id === id)
          if (!flavour) return null
          return (
            <div key={id} className="po-pill" style={{ background: `${flavour.hex}12`, borderColor: `${flavour.hex}40` }}>
              <div className="po-pill-emoji" style={{ background: flavour.hex }}>
                {flavour.emoji}
              </div>
              <div>
                <div className="po-pill-name">{flavour.name}</div>
                <div className="po-pill-qty">{qty > 1 ? `×${qty} puffies` : '×1 puffy'}</div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function BoxTags({ slots, flavours }: { slots: Array<string | null>; flavours: Flavour[] }) {
  const byId = new Map(flavours.map(f => [f.id, f]))
  return (
    <div className="tag-row">
      {summariseBox(slots).map(({ id, qty }) => {
        const f = byId.get(id)
        if (!f) return null
        return (
          <span className="order-tag" key={id}>
            <span className="qty">×{qty}</span>
            {f.name}
          </span>
        )
      })}
    </div>
  )
}
