import { xml } from "@odoo/owl";

export class NotepadApp {
    static template = xml`
      <textarea class="notepad" placeholder="Start typing..."/>`;
}
