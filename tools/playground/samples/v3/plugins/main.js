import { mount, onCleanup, signal, xml } from "@odoo/owl";

// Both views borrow the same Clock. Removing the Clock stops its timer.
class Clock {
    static local = xml`<div>Local time <t t-out="this.now().toLocaleTimeString()"/></div>`;
    static utc = xml`<div>UTC <t t-out="this.now().toUTCString().slice(17, 25)"/></div>`;

    now = signal(new Date());

    setup() {
        const id = setInterval(() => this.now.set(new Date()), 1000);
        onCleanup(() => clearInterval(id));
    }
}

class Root {
    static components = { Clock };
    static template = xml`
        <Clock>
            <Clock.local/>
            <Clock.utc/>
        </Clock>`;
}

mount(Root, document.body, { templates: TEMPLATES, dev: true });
