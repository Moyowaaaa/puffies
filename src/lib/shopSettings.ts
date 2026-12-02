export interface ShopSettings {
  startDate: string
  endDate: string
  openTime: string
  closeTime: string
  slotInterval: 15 | 30 | 60
  ordersPerSlot: number
  autoPushMinutes: 0 | 10 | 15 | 20
  loyaltyActive: boolean
  stampsToFree: number
  freeBox: 'small' | 'large'
  /** Local date the popup was closed early. That day is not bookable. */
  popupEndedOn: string | null
}

const KEY = 'puffies_shop_settings'

export const DEFAULT_SHOP_SETTINGS: ShopSettings = {
  startDate: '2026-11-14',
  endDate: '2026-12-14',
  openTime: '11:00',
  closeTime: '17:00',
  slotInterval: 30,
  ordersPerSlot: 10,
  autoPushMinutes: 15,
  loyaltyActive: true,
  stampsToFree: 5,
  freeBox: 'small',
  popupEndedOn: null,
}

export function localDateString(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

export function readShopSettings(): ShopSettings {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return DEFAULT_SHOP_SETTINGS
    const parsed = JSON.parse(raw) as Partial<ShopSettings>
    return { ...DEFAULT_SHOP_SETTINGS, ...parsed }
  } catch {
    return DEFAULT_SHOP_SETTINGS
  }
}

export function writeShopSettings(settings: ShopSettings) {
  localStorage.setItem(KEY, JSON.stringify(settings))
}

export function formatClock(time: string) {
  const [h, m] = time.split(':').map(Number)
  if (Number.isNaN(h) || Number.isNaN(m)) return time
  const ap = h >= 12 ? 'pm' : 'am'
  const hour = h % 12 || 12
  return `${hour}:${String(m).padStart(2, '0')}${ap}`
}

export function buildCollectionSlots(settings: ShopSettings) {
  const [oh, om] = settings.openTime.split(':').map(Number)
  const [ch, cm] = settings.closeTime.split(':').map(Number)
  const start = oh * 60 + om
  const end = ch * 60 + cm
  const step = settings.slotInterval
  const slots: Array<{ time: string; spotsLeft: number }> = []
  if (!step || end <= start) return slots
  for (let t = start; t < end; t += step) {
    const hours = Math.floor(t / 60)
    const minutes = t % 60
    const ap = hours >= 12 ? 'pm' : 'am'
    const hour = hours % 12 || 12
    slots.push({
      time: `${hour}:${String(minutes).padStart(2, '0')}${ap}`,
      spotsLeft: Math.max(0, settings.ordersPerSlot),
    })
  }
  return slots
}
