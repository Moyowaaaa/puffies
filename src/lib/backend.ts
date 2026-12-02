import { supabase } from './supabase'
import type { Box, BoxSize, BoxSizeOption, Flavour, Order, OrderSource, OrderStatus, StockMap } from '../types'

interface SlotRow {
  slot_index: number
  flavour_id: string
}

interface BoxRow {
  id: string
  box_size_id: string
  price_gbp: number | string
  order_box_slots: SlotRow[] | null
}

interface OrderRow {
  id: number
  source: string
  customer_name: string | null
  customer_email: string | null
  status: string
  total_gbp: number | string
  note: string | null
  pickup_slot: string | null
  pickup_date: string | null
  expires_at: string | null
  created_at: string
  order_boxes: BoxRow[] | null
}

const money = (n: number | string) => Number(n)

function toOrder(row: OrderRow): Order {
  const boxes: Box[] = (row.order_boxes ?? []).map(b => {
    const size: BoxSize = b.box_size_id === 'large' ? 'large' : 'small'
    const slots: Array<string | null> = Array(size === 'small' ? 4 : 8).fill(null)
    for (const slot of b.order_box_slots ?? []) {
      if (slot.slot_index < slots.length) slots[slot.slot_index] = slot.flavour_id
    }
    return { size, slots, price: money(b.price_gbp) }
  })

  return {
    id: row.id,
    name: row.customer_name ?? 'Walk-in',
    email: row.customer_email ?? undefined,
    source: row.source as OrderSource,
    status: row.status as OrderStatus,
    total: money(row.total_gbp),
    boxes,
    note: row.note ?? undefined,
    slot: row.pickup_slot ?? undefined,
    pickupDate: row.pickup_date ?? undefined,
    createdAt: row.created_at,
    placedAt: new Date(row.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
    secondsLeft: row.expires_at
      ? Math.max(0, Math.round((Date.parse(row.expires_at) - Date.now()) / 1000))
      : undefined,
  }
}

export async function fetchOrders(): Promise<Order[]> {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('orders')
    .select('*, order_boxes(id, box_size_id, price_gbp, order_box_slots(slot_index, flavour_id))')
    .order('id', { ascending: false })

  if (error) {
    console.error('[puffies] fetchOrders failed:', error.message)
    return []
  }
  return (data as unknown as OrderRow[]).map(toOrder)
}

export async function insertOrder(order: Omit<Order, 'placedAt'>): Promise<number | null> {
  if (!supabase) return null

  const { data: inserted, error } = await supabase
    .from('orders')
    .insert({
      source: order.source,
      customer_name: order.name,
      customer_email: order.email ?? null,
      status: order.status,
      total_gbp: order.total,
      note: order.note ?? null,
      pickup_slot: order.slot ?? null,
      pickup_date: order.pickupDate ?? null,
      expires_at: order.secondsLeft ? new Date(Date.now() + order.secondsLeft * 1000).toISOString() : null,
    })
    .select('id')
    .single()

  if (error || !inserted) {
    console.error('[puffies] insertOrder failed:', error?.message)
    return null
  }

  const orderId = Number((inserted as { id: number }).id)
  const boxRows = order.boxes.map(b => ({
    order_id: orderId,
    box_size_id: b.size,
    price_gbp: b.price,
  }))
  const { data: insertedBoxes, error: boxError } = await supabase
    .from('order_boxes')
    .insert(boxRows)
    .select('id')

  if (boxError || !insertedBoxes) {
    console.error('[puffies] insertOrder boxes failed:', boxError?.message)
    return orderId
  }

  const boxIds = (insertedBoxes as Array<{ id: string }>).map(b => b.id)
  const slots = order.boxes.flatMap((b, i) =>
    b.slots
      .map((flavourId, slotIndex) =>
        flavourId ? { order_box_id: boxIds[i], slot_index: slotIndex, flavour_id: flavourId } : null,
      )
      .filter((row): row is { order_box_id: string; slot_index: number; flavour_id: string } => row !== null),
  )

  if (slots.length) {
    const { error: slotError } = await supabase.from('order_box_slots').insert(slots)
    if (slotError) console.error('[puffies] insertOrder slots failed:', slotError.message)
  }

  return orderId
}

export async function setOrderStatus(id: number, status: OrderStatus): Promise<void> {
  if (!supabase) return
  const { error } = await supabase.from('orders').update({ status }).eq('id', id)
  if (error) console.error('[puffies] setOrderStatus failed:', error.message)
}

/**
 * Staff edits from the till queue. Box/line details are rebuilt locally; the
 * order header (name, email, note, total) is persisted so other screens stay in sync.
 */
/** Staff adds or corrects the email on every order that belongs to one customer. */
export async function saveCustomerEmail(
  orderIds: number[],
  email: string,
  name: string,
  previousEmail?: string,
): Promise<void> {
  if (!supabase || orderIds.length === 0) return
  const next = email.trim()
  const { error } = await supabase.from('orders').update({ customer_email: next }).in('id', orderIds)
  if (error) {
    console.error('[puffies] saveCustomerEmail failed:', error.message)
    return
  }
  const prior = previousEmail?.trim()
  if (prior && prior.toLowerCase() !== next.toLowerCase()) {
    const { error: updateError } = await supabase.from('customers').update({ email: next, name }).eq('email', prior)
    if (!updateError) return
  }
  const { error: upsertError } = await supabase.from('customers').upsert({ email: next, name }, { onConflict: 'email' })
  if (upsertError) console.error('[puffies] saveCustomerEmail customer failed:', upsertError.message)
}

export async function fetchCustomerPhones(): Promise<Array<{ email: string | null; phone: string | null }>> {
  if (!supabase) return []
  const { data, error } = await supabase.from('customers').select('email, phone')
  if (error) {
    console.error('[puffies] fetchCustomerPhones failed:', error.message)
    return []
  }
  return (data ?? []) as Array<{ email: string | null; phone: string | null }>
}

export async function updateOrderMeta(
  id: number,
  patch: { name: string; email?: string; note?: string; total: number },
): Promise<void> {
  if (!supabase) return
  const { error } = await supabase
    .from('orders')
    .update({
      customer_name: patch.name,
      customer_email: patch.email ?? null,
      note: patch.note ?? null,
      total_gbp: patch.total,
    })
    .eq('id', id)
  if (error) console.error('[puffies] updateOrderMeta failed:', error.message)
}

/** Till "+10m": push a pending order's expiry out by another 10 minutes. */
export async function extendOrderExpiry(id: number, secondsLeft: number): Promise<void> {
  if (!supabase) return
  const { error } = await supabase
    .from('orders')
    .update({ expires_at: new Date(Date.now() + secondsLeft * 1000).toISOString() })
    .eq('id', id)
  if (error) console.error('[puffies] extendOrderExpiry failed:', error.message)
}

/** Subscribe to inserts and status changes. Returns an unsubscribe function. */
export function subscribeOrders(onChange: () => void): () => void {
  const client = supabase
  if (!client) return () => {}
  const channel = client
    .channel('puffies-orders')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, onChange)
    .subscribe()
  return () => {
    void client.removeChannel(channel)
  }
}

export async function fetchStock(): Promise<StockMap | null> {
  if (!supabase) return null
  const { data, error } = await supabase.from('flavours').select('id, stock_qty, sold_out')
  if (error) {
    console.error('[puffies] fetchStock failed:', error.message)
    return null
  }
  const stock: StockMap = {}
  for (const row of (data ?? []) as Array<{ id: string; stock_qty: number; sold_out: boolean }>) {
    stock[row.id] = { qty: row.stock_qty, isOut: row.sold_out }
  }
  return stock
}

const PHOTO_KEY = 'puffies_flavour_photos'

function readPhotos(): Record<string, string> {
  try {
    return JSON.parse(window.localStorage.getItem(PHOTO_KEY) ?? '{}') as Record<string, string>
  } catch {
    return {}
  }
}

function writePhoto(id: string, photo: string | undefined) {
  const photos = readPhotos()
  if (photo) photos[id] = photo
  else delete photos[id]
  try {
    window.localStorage.setItem(PHOTO_KEY, JSON.stringify(photos))
  } catch {
    // a large photo can exceed the browser store; the other fields still save
  }
}

export async function fetchMenu(): Promise<{ flavours: Flavour[]; stock: StockMap; boxes: BoxSizeOption[] } | null> {
  if (!supabase) return null
  const [flavourRes, boxRes] = await Promise.all([
    supabase.from('flavours').select('id, name, type, note, emoji, hex, active, sort_order, stock_qty, sold_out').order('sort_order'),
    supabase.from('box_sizes').select('id, name, slots, price_gbp, max_flavours, active'),
  ])
  if (flavourRes.error || boxRes.error) {
    console.error('[puffies] fetchMenu failed:', flavourRes.error?.message ?? boxRes.error?.message)
    return null
  }
  const photos = readPhotos()
  const stock: StockMap = {}
  const flavours: Flavour[] = (flavourRes.data ?? []).map(row => {
    const item = row as {
      id: string
      name: string
      type: 'sweet' | 'savoury'
      note: string
      emoji: string
      hex: string
      active: boolean
      stock_qty: number
      sold_out: boolean
    }
    stock[item.id] = { qty: item.stock_qty, isOut: item.sold_out || item.stock_qty === 0 }
    return {
      id: item.id,
      name: item.name,
      type: item.type,
      note: item.note,
      emoji: item.emoji,
      hex: item.hex,
      active: item.active,
      photo: photos[item.id],
    }
  })
  const boxes: BoxSizeOption[] = (boxRes.data ?? []).map(row => {
    const item = row as { id: BoxSize; name: string; slots: number; price_gbp: number | string; max_flavours: number; active: boolean }
    return {
      id: item.id,
      name: item.name,
      slots: item.slots,
      maxFlavours: item.max_flavours,
      priceFrom: Number(item.price_gbp),
      emoji: item.id === 'large' ? '📦' : '🍡',
      desc: `${item.slots} puffies`,
      active: item.active,
    }
  })
  return { flavours, stock, boxes }
}

export async function saveFlavour(flavour: Flavour): Promise<void> {
  if (!supabase) return
  writePhoto(flavour.id, flavour.photo)
  const { error } = await supabase
    .from('flavours')
    .update({
      name: flavour.name,
      emoji: flavour.emoji,
      note: flavour.note,
      type: flavour.type,
      hex: flavour.hex,
    })
    .eq('id', flavour.id)
  if (error) console.error('[puffies] saveFlavour failed:', error.message)
}

export async function insertFlavour(flavour: Flavour, qty: number): Promise<void> {
  if (!supabase) return
  writePhoto(flavour.id, flavour.photo)
  const { error } = await supabase.from('flavours').insert({
    id: flavour.id,
    name: flavour.name,
    type: flavour.type,
    note: flavour.note,
    emoji: flavour.emoji,
    hex: flavour.hex,
    active: true,
    stock_qty: qty,
    sold_out: qty === 0,
    sort_order: 100,
  })
  if (error) console.error('[puffies] insertFlavour failed:', error.message)
}

export async function fetchBoxSizes(): Promise<Array<{ id: string; name: string; slots: number; price: number; active: boolean }> | null> {
  if (!supabase) return null
  const { data, error } = await supabase.from('box_sizes').select('id, name, slots, price_gbp, active')
  if (error) {
    console.error('[puffies] fetchBoxSizes failed:', error.message)
    return null
  }
  return ((data ?? []) as Array<{ id: string; name: string; slots: number; price_gbp: number | string; active: boolean }>).map(row => ({
    id: row.id,
    name: row.name,
    slots: row.slots,
    price: Number(row.price_gbp),
    active: row.active,
  }))
}

export async function saveBoxSize(id: string, price: number, active: boolean): Promise<void> {
  if (!supabase) return
  const { error } = await supabase.from('box_sizes').update({ price_gbp: price, active }).eq('id', id)
  if (error) console.error('[puffies] saveBoxSize failed:', error.message)
}

const BANNER_KEY = 'puffies_email_banners'

export function readEmailBanner(id: string): string {
  try {
    const all = JSON.parse(window.localStorage.getItem(BANNER_KEY) ?? '{}') as Record<string, string>
    return all[id] ?? ''
  } catch {
    return ''
  }
}

export function writeEmailBanner(id: string, banner: string) {
  try {
    const all = JSON.parse(window.localStorage.getItem(BANNER_KEY) ?? '{}') as Record<string, string>
    if (banner) all[id] = banner
    else delete all[id]
    window.localStorage.setItem(BANNER_KEY, JSON.stringify(all))
  } catch {
    // the template text still saves
  }
}

export interface EmailTemplateRow {
  id: string
  title: string
  trigger: string
  subject: string
  body: string
  delayHours: number
  active: boolean
}

export interface EmailSendRow {
  id: string
  templateId: string
  name: string
  email: string
  sentAt: string
  status: string
}

export async function fetchEmailTemplates(): Promise<EmailTemplateRow[] | null> {
  if (!supabase) return null
  const { data, error } = await supabase
    .from('email_templates')
    .select('id, title, trigger, subject, body, delay_hours, active')
  if (error) {
    console.error('[puffies] fetchEmailTemplates failed:', error.message)
    return null
  }
  return (data ?? []).map(row => {
    const item = row as {
      id: string
      title: string
      trigger: string
      subject: string
      body: string
      delay_hours: number
      active: boolean
    }
    return {
      id: item.id,
      title: item.title,
      trigger: item.trigger,
      subject: item.subject,
      body: item.body,
      delayHours: item.delay_hours,
      active: item.active,
    }
  })
}

export async function saveEmailTemplate(row: EmailTemplateRow): Promise<void> {
  if (!supabase) return
  const { error } = await supabase
    .from('email_templates')
    .update({
      title: row.title,
      trigger: row.trigger,
      subject: row.subject,
      body: row.body,
      delay_hours: row.delayHours,
      active: row.active,
    })
    .eq('id', row.id)
  if (error) console.error('[puffies] saveEmailTemplate failed:', error.message)
}

export async function fetchEmailSends(): Promise<EmailSendRow[] | null> {
  if (!supabase) return null
  const { data, error } = await supabase
    .from('email_sends')
    .select('id, template_id, sent_at, status, customers(name, email)')
    .order('sent_at', { ascending: false })
  if (error) {
    console.error('[puffies] fetchEmailSends failed:', error.message)
    return null
  }
  return (data ?? []).map(row => {
    const item = row as {
      id: string
      template_id: string
      sent_at: string
      status: string
      customers: { name: string; email: string | null } | { name: string; email: string | null }[] | null
    }
    const customer = Array.isArray(item.customers) ? item.customers[0] : item.customers
    return {
      id: item.id,
      templateId: item.template_id,
      name: customer?.name || 'Customer',
      email: customer?.email || '',
      sentAt: item.sent_at,
      status: item.status,
    }
  })
}

export async function recordEmailSend(templateId: string, email: string, name: string): Promise<boolean> {
  if (!supabase) return false
  const { data: existing, error: lookupError } = await supabase.from('customers').select('id').eq('email', email).maybeSingle()
  if (lookupError) {
    console.error('[puffies] recordEmailSend lookup failed:', lookupError.message)
    return false
  }
  let customerId = (existing as { id: string } | null)?.id
  if (!customerId) {
    const { data: created, error: createError } = await supabase
      .from('customers')
      .insert({ name, email })
      .select('id')
      .single()
    if (createError || !created) {
      console.error('[puffies] recordEmailSend customer failed:', createError?.message)
      return false
    }
    customerId = (created as { id: string }).id
  }
  const { error } = await supabase.from('email_sends').insert({ template_id: templateId, customer_id: customerId, status: 'sent' })
  if (error) {
    console.error('[puffies] recordEmailSend failed:', error.message)
    return false
  }
  return true
}

export async function saveStock(id: string, qty: number, isOut: boolean): Promise<void> {
  if (!supabase) return
  const { error } = await supabase
    .from('flavours')
    .update({ stock_qty: qty, sold_out: isOut })
    .eq('id', id)
  if (error) console.error('[puffies] saveStock failed:', error.message)
}
