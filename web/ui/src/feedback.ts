// Feedback at the hand: short success notes at the bottom of the screen and confirmation dialogs.

import { html, render } from 'lit'
import type { FvDialog } from './elements'

/** TOAST_MS is how long a success note stays. */
export const TOAST_MS = 6000

/** fv-hinweise: one live region per page, at the bottom of the screen. */
export class FvToasts extends HTMLElement {
  connectedCallback() {
    this.setAttribute('role', 'status')
    this.setAttribute('aria-live', 'polite')
  }
}
if (!customElements.get('fv-hinweise')) customElements.define('fv-hinweise', FvToasts)

function region(): FvToasts {
  let r = document.querySelector<FvToasts>('fv-hinweise')
  if (!r) {
    r = document.createElement('fv-hinweise') as FvToasts
    document.body.append(r)
  }
  return r
}
// The live region must exist before the first note, or screen readers miss it.
region()

/** toast shows a success note for six seconds. */
export function toast(text: string): void {
  if (!text) return
  const r = region()
  const note = document.createElement('p')
  note.className = 'toast'
  note.textContent = text
  r.append(note)
  setTimeout(() => note.remove(), TOAST_MS)
}

export interface ConfirmOptions {
  title: string
  text: string
  /** confirm is the label of the button that runs the action: verb and object. */
  confirm: string
  cancel?: string
  danger?: boolean
}

/** confirmDialog asks before an action and resolves true only on the confirm button. Esc cancels. */
export function confirmDialog(o: ConfirmOptions): Promise<boolean> {
  return new Promise((done) => {
    const host = document.createElement('div')
    document.body.append(host)
    let result = false
    // Browser back leaves the page; the question no longer applies.
    const back = () => close(false)
    window.addEventListener('popstate', back, { once: true })
    const close = (ok: boolean) => {
      result = ok
      host.querySelector<FvDialog>('fv-dialog')?.close()
    }
    render(
      html`<fv-dialog heading=${o.title} @close=${() => {
        window.removeEventListener('popstate', back)
        host.remove()
        done(result)
      }}>
        <p>${o.text}</p>
        <p class="buttons">
          <button type="button" class=${o.danger ? 'danger' : 'primary'} @click=${() => close(true)}>${o.confirm}</button>
          <button type="button" class="cancel" @click=${() => close(false)}>${o.cancel ?? 'Abbrechen'}</button>
        </p>
      </fv-dialog>`,
      host,
    )
    const d = host.querySelector<FvDialog>('fv-dialog')!
    void d.updateComplete.then(() => {
      d.show()
      // Enter alone must not start a dangerous action.
      if (o.danger) host.querySelector<HTMLElement>('.cancel')?.focus()
    })
  })
}
