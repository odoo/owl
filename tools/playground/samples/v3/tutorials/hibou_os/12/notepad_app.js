import { xml, use } from "@odoo/owl";
import { NotepadPlugin } from "./notepad_plugin";

export class NotepadApp {
    static template = xml`
      <textarea class="notepad" placeholder="Start typing..." t-model="this.notepad.text"/>`;

    notepad = use(NotepadPlugin);
}
