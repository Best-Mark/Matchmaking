const mq = typeof window !== 'undefined' && window.matchMedia
  ? window.matchMedia('(min-width: 1024px) and (pointer: fine)')
  : null

export function isPC() {
  return mq ? mq.matches : false
}

export function onDeviceChange(fn) {
  if (mq && mq.addEventListener) mq.addEventListener('change', fn)
}
