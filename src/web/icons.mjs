// Original single-weight line icons shared by the toolbar and the menus.
const strokes={
  camera:'M8.4 5 10 3.3h4L15.6 5l.9 1H19a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3h2.6Z M16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M18.6 9h.1',
  history:'M5 17.4Q2 15 2.2 11.5a9.8 8.5 0 1 1 9.8 8.6c-1.25 0-2.53-.2-3.56-.54l-4.2 1.36L5 17.4Zm2-5.7h.1m4.85 0h.1m4.85 0h.1',
  mute:'M4.5 8.5H7L12 4v16l-5-4.5H4.5a1.7 1.7 0 0 1-1.7-1.7v-3.6a1.7 1.7 0 0 1 1.7-1.7ZM16.7 9.55l4.8 4.9m0-4.9-4.8 4.9',
  sound:'M4.5 8.5H7L12 4v16l-5-4.5H4.5a1.7 1.7 0 0 1-1.7-1.7v-3.6a1.7 1.7 0 0 1 1.7-1.7ZM16 8.4a5.5 5.5 0 0 1 0 7.2m3-10.2a9.75 9.75 0 0 1 0 13.2',
  settings:'M9.6 4.6l.56-2h3.7l.54 2 2.4 1.36 2.06-.48 1.9 3.15-1.55 1.64v3.46l1.55 1.64-1.9 3.15-2.06-.48-2.4 1.36-.54 2h-3.7l-.56-2-2.4-1.36-2.05.48-1.9-3.15 1.55-1.64v-3.46L3.25 8.63l1.9-3.15 2.05.48z M15.4 12a3.4 3.4 0 1 1-6.8 0 3.4 3.4 0 0 1 6.8 0',
  plus:'M5 12h14M12 5v14',x:'M6 6l12 12M18 6 6 18',
  send:'M3.1 10.3a.76.76 0 0 0 .07 1.45L10 14l2.45 6.95q.57 1.35 1.53.04l7.14-17.35q.4-1.12-.84-.79L3.1 10.3ZM10 14l5-5',
  stop:'M7 5h10q2 0 2 2v10q0 2-2 2H7q-2 0-2-2V7q0-2 2-2',
  frame:'M9 4H6Q4 4 4 6v3m0 6v3q0 2 2 2h3m6 0h3q2 0 2-2v-3m0-6V6q0-2-2-2h-3M10 10h4v4h-4Z',
  person:'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 20c0-7 16-7 16 0',
  eye:'M2 12Q12-4 22 12 12 28 2 12M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  smile:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0 M8.5 10h.1m6.8 0h.1M9 15q3 3 6 0',
  photo:'M5 4H19q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM3 17l5-5 4 4 3-3 6 6 M17 9a1.4 1.4 0 1 1-2.8 0 1.4 1.4 0 1 1 2.8 0',
  hand:'M7 13V5a1.65 1.65 0 0 1 3.3 0v5.5-7a1.65 1.65 0 1 1 3.3 0v7-5.4a1.65 1.65 0 0 1 3.3 0v6.4-3.8a1.65 1.65 0 0 1 3.3 0V15a7.2 6.8 0 0 1-13.1 4l-4.2-6.3c-1.7-3.6.75-4.5 2.2-2.6Z',
  spark:'m10 5 2.5 6.5L19 14l-6.5 2.5L10 23l-2.5-6.5L1 14l6.5-2.5Z M18.5 1v7m-3.5-3.5h7',
  link:'M9 14.5l6-6M10.5 7l2.7-2.7c4.75-4.75 11.25 1.75 6.5 6.5L17 13.5M13.5 17l-2.7 2.7c-4.75 4.75-11.25-1.75-6.5-6.5L7 10.5'
}
export function icon(button,name){
  const create=key=>document.createElementNS('http://www.w3.org/2000/svg',key)
  const svg=create('svg'),path=create('path')
  svg.setAttribute('viewBox','0 0 24 24')
  svg.setAttribute('aria-hidden','true')
  for(const [key,value] of Object.entries({d:strokes[name],stroke:'currentColor','stroke-width':1.85,'stroke-linecap':'round','stroke-linejoin':'round',fill:name==='stop'?'currentColor':'none'}))path.setAttribute(key,value)
  svg.append(path)
  button.querySelector('svg')?.remove()
  button.prepend(svg)
  if(button.getAttribute('aria-label'))button.title=button.getAttribute('aria-label')
}
export const paintIcons=()=>document.querySelectorAll('[data-icon]').forEach(el=>icon(el,el.dataset.icon))
