import { mount, xml } from "@odoo/owl";

class Counter {
    static template = xml`<div>hello owl</div>`;
}

mount(Counter, document.body, { templates: TEMPLATES, dev: true });
