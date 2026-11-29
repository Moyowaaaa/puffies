import { useMemo, useState } from 'react'
import { BoxTags } from '../components/BoxBuilder'
import { FLAVOURS } from '../data/mock'
import { boxTypeLabel } from '../lib/pricing'
import type { Order, OrderStatus } from '../types'

interface Props {
  orders: Order[]
  onSetStatus: (id: number, status: OrderStatus) => void
}

function Ticket({ order, onSetStatus }: { order: Order; onSetStatus: (id: number, status: OrderStatus) => void }) {
  const ready = order.status === 'ready'
  return (
    <div className={`order-card${ready ? ' ready' : ''}`}>
      <div className="oc-head">
        <div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
            <span className="oc-num">#{order.id}</span>
            <span className="oc-name">{order.name}</span>
          </div>
          <div className="oc-meta">
            {order.source === 'preorder' ? '⏰ Pre-order' : order.source === 'kiosk' ? '🖥️ Kiosk' : 'Walk-in'} ·{' '}
            {order.boxes.length > 1 ? `${order.boxes.length} boxes` : '1 box'}
          </div>
        </div>
        <div className={`oc-time ${ready ? 'ready' : order.source === 'preorder' ? 'preorder' : 'new'}`}>
          {ready ? 'Ready ✓' : order.placedAt}
        </div>
      </div>

      {order.boxes.map((b, i) => (
        <div key={i} style={{ marginBottom: 8 }}>
          <div
            style={{
              fontSize: 11,
              fontWeight: 700,
              color: '#6b6456',
              textTransform: 'uppercase',
              letterSpacing: '.05em',
              marginBottom: 4,
            }}
          >
            {order.boxes.length > 1 ? `Box ${i + 1} · ` : ''}
            {boxTypeLabel(b.size, b.slots, FLAVOURS)}
          </div>
          <BoxTags slots={b.slots} flavours={FLAVOURS} />
        </div>
      ))}

      {order.note && (
        <div
          style={{
            background: '#fffbeb',
            border: '1.5px solid #fde68a',
            borderRadius: 7,
            padding: '5px 8px',
            marginBottom: 8,
            fontSize: 11,
            color: '#92400e',
            fontWeight: 600,
          }}
        >
          📝 {order.note}
        </div>
      )}

      <div className="oc-actions">
        {ready ? (
          <button className="btn-green" onClick={() => onSetStatus(order.id, 'collected')}>
            Collected →
          </button>
        ) : (
          <button className="btn-green" onClick={() => onSetStatus(order.id, 'ready')}>
            ✓ Mark ready
          </button>
        )}
      </div>
    </div>
  )
}

export default function KitchenScreen({ orders, onSetStatus }: Props) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'preorder'>('all')

  const active = useMemo(() => {
    const q = query.trim().toLowerCase()
    return orders.filter(o => {
      if (o.status !== 'in_queue' && o.status !== 'ready') return false
      if (filter === 'preorder' && o.source !== 'preorder') return false
      if (q && !o.name.toLowerCase().includes(q) && !String(o.id).includes(q)) return false
      return true
    })
  }, [orders, query, filter])

  const making = active.filter(o => o.status === 'in_queue')
  const ready = active.filter(o => o.status === 'ready')

  // Wireframe: searching can "pull forward" a scheduled pre-order into the queue early.
  const scheduled = useMemo(() => {
    const q = query.trim().toLowerCase()
    return orders.filter(
      o =>
        o.status === 'pending' &&
        o.source === 'preorder' &&
        (!q || o.name.toLowerCase().includes(q) || String(o.id).includes(q) || (o.slot ?? '').toLowerCase().includes(q)),
    )
  }, [orders, query])

  return (
    <div className="page">
      <div className="kitchen-head">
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
        <div className="kitchen-counts">
          <div className="kcount">
            <div className="kcount-num amber">{making.length}</div>
            <div className="kcount-label">In queue</div>
          </div>
          <div className="kcount">
            <div className="kcount-num green">{ready.length}</div>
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
            onChange={e => setQuery(e.target.value)}
            aria-label="Search tickets"
            style={{ margin: 0, flex: 1, width: 'auto' }}
          />
          <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
            {(['all', 'preorder'] as const).map(f => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                style={{
                  fontFamily: 'Poppins',
                  fontSize: 11,
                  fontWeight: 700,
                  padding: '7px 11px',
                  borderRadius: 8,
                  border: 'none',
                  cursor: 'pointer',
                  background: filter === f ? '#1A4FA0' : '#f3f0eb',
                  color: filter === f ? 'white' : '#6b6456',
                }}
              >
                {f === 'all' ? 'All' : 'Pre-orders'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {scheduled.length > 0 && (
        <div style={{ background: '#EEF3FA', borderBottom: '1px solid #d6e2f5', padding: '10px 12px' }}>
          <div
            style={{
              fontFamily: 'Poppins',
              fontSize: 11,
              fontWeight: 700,
              color: '#1A4FA0',
              textTransform: 'uppercase',
              letterSpacing: '.05em',
              marginBottom: 8,
            }}
          >
            ⏰ Scheduled pre-orders
          </div>
          {scheduled.map(o => (
            <div
              key={o.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                background: 'white',
                borderRadius: 10,
                padding: '8px 10px',
                marginBottom: 6,
              }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#1a1a2e' }}>
                  #{o.id} · {o.name}
                </div>
                <div style={{ fontSize: 11, color: '#6b6456' }}>{o.slot} slot · {o.boxes.length} box{o.boxes.length === 1 ? '' : 'es'}</div>
              </div>
              <button
                className="btn-blue"
                style={{ padding: '7px 12px', fontSize: 12 }}
                onClick={() => onSetStatus(o.id, 'in_queue')}
              >
                Pull forward →
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="kitchen-board">
        <div className="kitchen-col">
          <div className="kitchen-col-heading">In queue</div>
          {making.length === 0 && <div className="empty-col">Kitchen is clear</div>}
          {making.map(o => (
            <Ticket key={o.id} order={o} onSetStatus={onSetStatus} />
          ))}
        </div>
        <div className="kitchen-col ready">
          <div className="kitchen-col-heading">
            Ready to collect <span className="kb-badge">{ready.length}</span>
          </div>
          {ready.length === 0 && <div className="empty-col">Nothing ready yet</div>}
          {ready.map(o => (
            <Ticket key={o.id} order={o} onSetStatus={onSetStatus} />
          ))}
        </div>
      </div>
    </div>
  )
}
