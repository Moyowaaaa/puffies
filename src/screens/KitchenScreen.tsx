import { useEffect, useMemo, useState, type DragEvent } from 'react'
import { BoxTags } from '../components/BoxBuilder'
import { PuffiesFace } from '../components/PuffiesMark'
import type { Box, Flavour, Order, OrderStatus } from '../types'

interface Props {
  orders: Order[]
  flavours: Flavour[]
  onSetStatus: (id: number, status: OrderStatus) => void
}

function minutesSince(iso: string | undefined, now: number) {
  if (!iso) return 0
  const time = Date.parse(iso)
  if (Number.isNaN(time)) return 0
  return Math.max(0, Math.floor((now - time) / 60000))
}

function flavourKind(box: Box, flavours: Flavour[]) {
  const types = new Set(
    box.slots
      .filter((id): id is string => Boolean(id))
      .map(id => flavours.find(flavour => flavour.id === id)?.type)
      .filter(Boolean),
  )
  if (types.has('sweet') && types.has('savoury')) return 'combo'
  if (types.has('savoury')) return 'savoury'
  return 'sweet'
}

function sizeWord(size: Box['size']) {
  return size === 'small' ? 'Small' : 'Large'
}

function kindWord(kind: ReturnType<typeof flavourKind>) {
  if (kind === 'combo') return 'Combo'
  if (kind === 'savoury') return 'Savoury'
  return 'Sweet'
}

function cardMeta(order: Order, flavours: Flavour[]) {
  const walkIn = order.source === 'preorder' ? '' : 'Walk-in · '
  if (order.boxes.length > 1) return `${walkIn}${order.boxes.length} boxes`
  const box = order.boxes[0]
  if (!box) return walkIn.trim() || 'Box'
  if (order.source === 'preorder' || flavourKind(box, flavours) !== 'combo') return `${walkIn}${sizeWord(box.size)} Box`
  return `${walkIn}${sizeWord(box.size)} Combo`
}

function Ticket({
  order,
  flavours,
  minutes,
  highlighted,
  onSetStatus,
}: {
  order: Order
  flavours: Flavour[]
  minutes: number
  highlighted: boolean
  onSetStatus: (id: number, status: OrderStatus) => void
}) {
  const ready = order.status === 'ready'
  const preorder = order.source === 'preorder'
  const late = !ready && !preorder && minutes >= 6
  const slot = order.slot?.replace(/\s*slot$/i, '')

  return (
    <div
      className={`order-card${ready ? ' ready' : ''}${!ready && preorder ? ' preorder making' : ''}${highlighted ? ' search-hit' : ''}`}
      draggable
      onDragStart={event => {
        if ((event.target as HTMLElement).closest('button')) {
          event.preventDefault()
          return
        }
        event.dataTransfer.setData('text/plain', String(order.id))
        event.dataTransfer.effectAllowed = 'move'
      }}
    >
      {!ready && preorder && (
        <div className="pre-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
            <span className="pre-badge">⏰ Pre-order</span>
            {slot && <span className="pre-slot">{slot} slot</span>}
          </div>
          <span className="pre-pushed">Auto-pushed</span>
        </div>
      )}

      <div className="oc-head">
        <div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
            <span className="oc-num">#{order.id}</span>
            <span className="oc-name">{order.name}</span>
          </div>
          <div className="oc-meta">{cardMeta(order, flavours)}</div>
        </div>
        {ready ? (
          <div className="oc-time ready">Ready ✓</div>
        ) : preorder ? (
          <span className="kitchen-timer">⏱ {minutes} min</span>
        ) : (
          <div className={`oc-time${late ? ' warn' : ' new'}`}>{late ? `⚠ ${minutes} min` : `${minutes} min ago`}</div>
        )}
      </div>

      {order.boxes.map((box, index) => (
        <div key={index}>
          {order.boxes.length > 1 && (
            <div className="kb-box-label">
              Box {index + 1} · {sizeWord(box.size)} {kindWord(flavourKind(box, flavours))}
            </div>
          )}
          <div className="oc-items" style={index < order.boxes.length - 1 ? { marginBottom: 8 } : undefined}>
            <BoxTags slots={box.slots} flavours={flavours} />
          </div>
        </div>
      ))}

      {order.note && <div className="kitchen-note">📝 {order.note}</div>}

      <div className="oc-actions">
        {ready ? (
          <button type="button" className="btn-collected" onClick={() => onSetStatus(order.id, 'collected')}>
            Collected →
          </button>
        ) : (
          <button type="button" className="btn-ready" onClick={() => onSetStatus(order.id, 'ready')}>
            ✓ Mark ready
          </button>
        )}
      </div>
    </div>
  )
}

export default function KitchenScreen({ orders, flavours, onSetStatus }: Props) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'preorder'>('all')
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15000)
    return () => window.clearInterval(timer)
  }, [])

  const board = useMemo(
    () => orders.filter(order => order.status === 'in_queue' || order.status === 'ready'),
    [orders],
  )
  const makingAll = board.filter(order => order.status === 'in_queue')
  const readyAll = board.filter(order => order.status === 'ready')

  const active = useMemo(() => {
    const q = query.trim().toLowerCase()
    return orders.filter(order => {
      if (order.status !== 'in_queue' && order.status !== 'ready') return false
      if (filter === 'preorder' && order.source !== 'preorder') return false
      if (!q) return true
      const haystack = `${order.name} ${order.id} ${order.slot ?? ''} ${order.note ?? ''}`.toLowerCase()
      return haystack.includes(q)
    })
  }, [orders, query, filter])

  const making = active.filter(order => order.status === 'in_queue')
  const ready = active.filter(order => order.status === 'ready')
  const q = query.trim().toLowerCase()

  const dropStatus = (event: DragEvent, status: OrderStatus) => {
    event.preventDefault()
    const id = Number(event.dataTransfer.getData('text/plain'))
    if (!id) return
    const order = orders.find(item => item.id === id)
    if (order && order.status !== status && (order.status === 'in_queue' || order.status === 'ready')) {
      onSetStatus(id, status)
    }
  }

  return (
    <div className="page">
      <div className="kitchen-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, color: 'white' }}>
          <PuffiesFace width={54} height={38} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <h2 className="kitchen-title">Kitchen</h2>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                background: 'rgba(78,214,138,.15)',
                color: '#4ED68A',
                borderRadius: 20,
                padding: '3px 10px',
                fontSize: 11,
                fontWeight: 700,
              }}
            >
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#4ED68A' }} /> Live sync
            </span>
          </div>
        </div>
        <div className="kitchen-counts">
          <div className="kcount">
            <div className="kcount-num amber">{makingAll.length}</div>
            <div className="kcount-label">In queue</div>
          </div>
          <div className="kcount" style={{ marginLeft: 16 }}>
            <div className="kcount-num green">{readyAll.length}</div>
            <div className="kcount-label">Ready</div>
          </div>
        </div>
      </div>

      <div style={{ background: 'white', borderBottom: '1px solid #ede8df' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '14px 12px 10px' }}>
          <input
            className="search-bar"
            placeholder="🔍  Search or pull forward a pre-order…"
            value={query}
            onChange={event => setQuery(event.target.value)}
            aria-label="Search tickets"
            style={{ margin: 0, flex: 1, width: 'auto' }}
          />
          <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
            {(['all', 'preorder'] as const).map(mode => (
              <button
                key={mode}
                type="button"
                onClick={() => setFilter(mode)}
                style={{
                  fontFamily: 'Poppins',
                  fontSize: 11,
                  fontWeight: 700,
                  padding: '7px 11px',
                  borderRadius: 8,
                  background: filter === mode ? '#1A4FA0' : '#f3f0eb',
                  color: filter === mode ? 'white' : '#6b6456',
                }}
              >
                {mode === 'all' ? 'All' : 'Pre-orders'}
              </button>
            ))}
          </div>
        </div>

        <div className="kitchen-board">
          <div className="kitchen-col" onDragOver={event => event.preventDefault()} onDrop={event => dropStatus(event, 'in_queue')}>
            <div className="kitchen-col-heading">
              Making <span className="kb-badge making">{makingAll.length}</span>
            </div>
            {making.map(order => (
              <Ticket
                key={order.id}
                order={order}
                flavours={flavours}
                minutes={minutesSince(order.createdAt, now)}
                highlighted={Boolean(q) && order.source === 'preorder'}
                onSetStatus={onSetStatus}
              />
            ))}
          </div>
          <div className="kitchen-col ready" onDragOver={event => event.preventDefault()} onDrop={event => dropStatus(event, 'ready')}>
            <div className="kitchen-col-heading">
              Ready to collect <span className="kb-badge">{readyAll.length}</span>
            </div>
            {ready.map(order => (
              <Ticket
                key={order.id}
                order={order}
                flavours={flavours}
                minutes={minutesSince(order.createdAt, now)}
                highlighted={Boolean(q) && order.source === 'preorder'}
                onSetStatus={onSetStatus}
              />
            ))}
            {ready.length === 0 && <div className="kitchen-empty-hint">Orders appear here when ready</div>}
          </div>
        </div>
      </div>
    </div>
  )
}
