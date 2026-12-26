import { Component, createRef, useLayoutEffect, useRef } from 'react'

// Movement that needs more than CSS. Nothing here holds anything up: a change is on the page at once and only looks as if
// it is still travelling, so clicks always land on what is really there, and a new change carries on from wherever things are.
const EASE = 'cubic-bezier(.2, .8, .2, 1)'
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const at = (el) => el.getBoundingClientRect()

// Where a dragged name was let go: it lands from there, not from the place it was picked up.
let drop = null
export const droppedAt = (name, e) => { drop = { name, x: e.clientX, y: e.clientY } }

const named = (box) => new Map([...box.querySelectorAll('[data-glide]')].map((el) => [el.dataset.glide, { el, box: at(el), home: el.parentElement, homeBox: at(el.parentElement) }]))

// Everything inside marked data-glide="its name" travels to its new place when `watch` changes: another cell, or another
// spot in the same one. When `page` changes (weeks and days, in order) the whole of it comes in from that side instead.
export class Glide extends Component {
  box = createRef()

  // read just before the page changes, so something still on its way is caught where it is
  getSnapshotBeforeUpdate(prev) {
    return prev.page === this.props.page && prev.watch !== this.props.watch && !still() ? named(this.box.current) : null
  }

  componentDidUpdate(prev, _, before) {
    const landed = drop
    drop = null
    if (still()) return
    if (prev.page !== this.props.page) {
      const from = this.props.page > prev.page ? 28 : -28
      this.box.current.animate([{ opacity: 0, transform: `translateX(${from}px)` }, { opacity: 1, transform: 'none' }], { duration: 260, easing: EASE })
    }
    if (!before) return
    for (const el of this.box.current.querySelectorAll('[data-glide]')) for (const a of el.getAnimations()) if (a.id === 'glide') a.cancel()
    // read every new place before moving anything, or each move would make the browser work out the page again
    for (const [name, now] of named(this.box.current)) {
      const was = before.get(name)
      if (!was) {
        now.el.animate([{ opacity: 0, transform: 'scale(.7)' }, { opacity: 1, transform: 'none' }], { id: 'glide', duration: 200, easing: EASE })
        continue
      }
      let [x, y] = [was.box.left - now.box.left, was.box.top - now.box.top]
      if (landed?.name === name) [x, y] = [landed.x - now.box.left - now.box.width / 2, landed.y - now.box.top - now.box.height / 2]
      // still in its own cell: only its move within it counts, not the whole row getting taller or shorter
      else if (was.home === now.home) [x, y] = [x - was.homeBox.left + now.homeBox.left, y - was.homeBox.top + now.homeBox.top]
      const far = Math.hypot(x, y)
      if (far < 1) continue
      now.el.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { id: 'glide', duration: Math.min(420, 200 + far * 0.3), easing: EASE })
    }
  }

  render() {
    return <div ref={this.box} className={this.props.className}>{this.props.children}</div>
  }
}

// A window or menu closes at once; what is seen leaving is a copy of it, which takes no clicks and isn't read out.
const OUT = { duration: 150, easing: 'ease-in', fill: 'forwards' }
export function copyLeaving(el) {
  const { left, top, width, height } = at(el)
  if (still() || !width) return () => {}
  const copy = el.cloneNode(true)
  const picks = el.querySelectorAll('select')
  copy.querySelectorAll('select').forEach((x, i) => { x.selectedIndex = picks[i].selectedIndex }) // the one thing a copy forgets
  const scrolled = [el, ...el.querySelectorAll('*')].map((x) => x.scrollTop)
  for (const x of [copy, ...copy.querySelectorAll('[id], [name], [role]')]) for (const k of ['id', 'name', 'role', 'popover']) x.removeAttribute(k)
  for (const x of [copy, ...copy.querySelectorAll('.rt-fade, .rt-pop, .rt-sheet, .rt-tick path')]) x.style.animation = 'none' // or it would open again
  copy.inert = true
  copy.setAttribute('aria-hidden', 'true')
  Object.assign(copy.style, { position: 'fixed', inset: 'auto', left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`, margin: 0, zIndex: 60, pointerEvents: 'none' })
  return () => {
    document.body.append(copy)
    ;[copy, ...copy.querySelectorAll('*')].forEach((x, i) => { if (scrolled[i]) x.scrollTop = scrolled[i] })
    for (const [cls, to] of [['rt-sheet', 'translateY(100%)'], ['rt-pop', 'translateY(6px) scale(.98)']]) {
      for (const x of [copy, ...copy.querySelectorAll(`.${cls}`)]) if (x.classList.contains(cls)) x.animate([{ transform: 'none' }, { transform: to }], OUT)
    }
    copy.animate([{ opacity: 1 }, { opacity: 0 }], OUT).finished.finally(() => copy.remove())
  }
}
// A box that leaves that way when it is taken off the page.
export function Leaving({ as: Tag = 'div', ...props }) {
  const box = useRef(null)
  useLayoutEffect(() => {
    const el = box.current
    return () => {
      const leave = copyLeaving(el)
      queueMicrotask(() => !el.isConnected && leave()) // React's development mode runs this without taking it away
    }
  }, [])
  return <Tag ref={box} {...props} />
}

// A list that unfolds and folds away. Folded, it can't be reached.
export const Fold = ({ open, id, className = '', children }) => (
  <div id={id} inert={!open} className={`rt-fold ${open ? 'rt-open' : ''} ${className}`}><div>{children}</div></div>
)

// A number that rolls up when it grows and down when it shrinks.
export function Count({ value }) {
  const el = useRef(null)
  const last = useRef(value)
  useLayoutEffect(() => {
    const up = value > last.current
    if (value === last.current) return
    last.current = value
    if (!still()) el.current.animate([{ opacity: 0, transform: `translateY(${up ? 70 : -70}%)` }, { opacity: 1, transform: 'none' }], { duration: 240, easing: EASE })
  }, [value])
  return <span ref={el} className="inline-block">{value}</span>
}

// The highlight behind the picked one of `count` equal choices; slides to the next. The row needs `relative isolate`.
export const Thumb = ({ at: i, count, gap = '0px', inset = '0.25rem', className }) => (
  <span
    aria-hidden="true"
    className={`rt-thumb absolute -z-1 ${className}`}
    style={{ left: inset, top: inset, bottom: inset, width: `calc((100% - 2 * ${inset} - ${count - 1} * ${gap}) / ${count})`, translate: `calc(${i} * (100% + ${gap}))` }}
  />
)
