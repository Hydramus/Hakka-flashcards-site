// Little "i" tips that work on a phone: tap to open, tap anywhere else (or Esc) to
// close. With a mouse they also open on hover. One shared bubble, positioned
// under the trigger (or above it if there's no room), clamped to the viewport.
//
// A trigger is any element with data-tip="plain text" or data-tip-id="<template id>".
// Triggers can be rendered at any time (e.g. inside a card face): we listen on document.
import { toneTableHTML } from './render';

let bubble: HTMLElement;
let openFor: HTMLElement | null = null;
let openedByHover = false;

const triggerOf = (t: EventTarget | null) =>
  (t as HTMLElement | null)?.closest?.<HTMLElement>('[data-tip], [data-tip-id]') ?? null;

function contentFor(trigger: HTMLElement): string | null {
  const id = trigger.dataset.tipId;
  if (id) {
    const tpl = document.getElementById(id) as HTMLTemplateElement | null;
    return tpl ? tpl.innerHTML : null;
  }
  const text = trigger.dataset.tip;
  if (!text) return null;
  const p = document.createElement('p');
  p.textContent = text;
  return p.outerHTML;
}

function place(trigger: HTMLElement): void {
  const r = trigger.getBoundingClientRect();
  const b = bubble.getBoundingClientRect();
  const margin = 12;
  let left = r.left + r.width / 2 - b.width / 2;
  left = Math.max(margin, Math.min(left, window.innerWidth - b.width - margin));
  let top = r.bottom + 10;
  if (top + b.height > window.innerHeight - margin && r.top - b.height - 10 > margin) top = r.top - b.height - 10;
  bubble.style.left = `${Math.round(left)}px`;
  bubble.style.top = `${Math.round(top)}px`;
}

function open(trigger: HTMLElement, byHover: boolean): void {
  const html = contentFor(trigger);
  if (!html) return;
  close();
  bubble.innerHTML = html;
  bubble.hidden = false;
  place(trigger);
  openFor = trigger;
  openedByHover = byHover;
  trigger.setAttribute('aria-expanded', 'true');
  trigger.setAttribute('aria-describedby', bubble.id);
}

export function closeTip(): void { close(); }

function close(): void {
  if (!openFor) return;
  openFor.setAttribute('aria-expanded', 'false');
  openFor.removeAttribute('aria-describedby');
  openFor = null;
  bubble.hidden = true;
}

export function initTips(): void {
  const tones = document.getElementById('tip-tones') as HTMLTemplateElement | null;
  if (tones) tones.innerHTML = toneTableHTML();
  const helpTones = document.getElementById('help-tones');
  if (helpTones) helpTones.innerHTML = toneTableHTML();

  bubble = document.createElement('div');
  bubble.id = 'tip-bubble';
  bubble.className = 'tip-bubble';
  bubble.setAttribute('role', 'tooltip');
  bubble.hidden = true;
  document.body.appendChild(bubble);

  document.addEventListener('click', e => {
    const t = triggerOf(e.target);
    if (t) {
      e.preventDefault();
      e.stopPropagation();
      // A click on a tip opened by hovering keeps it open (it's what the click wanted).
      if (openFor === t && !openedByHover) close();
      else if (openFor === t) openedByHover = false;
      else open(t, false);
      return;
    }
    if (openFor && !bubble.contains(e.target as Node)) close();
  }, true);

  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  window.addEventListener('resize', close);
  window.addEventListener('scroll', () => { if (openFor) place(openFor); }, { passive: true });

  document.addEventListener('pointerover', e => {
    if (e.pointerType !== 'mouse') return;
    const t = triggerOf(e.target);
    if (t && t !== openFor) open(t, true);
  });
  document.addEventListener('pointerout', e => {
    if (e.pointerType !== 'mouse' || !openedByHover || !openFor) return;
    const to = e.relatedTarget as Node | null;
    if (to && (openFor.contains(to) || bubble.contains(to))) return;
    if (triggerOf(e.target) === openFor) close();
  });
}
