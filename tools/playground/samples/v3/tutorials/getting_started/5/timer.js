import { xml, signal, useProps, t, onCleanup } from "@odoo/owl";

export class Timer {
    static template = xml`
      <div class="timer">
        <span t-out="this.value()"/>
      </div>`;

    props = useProps({
        increment: t.number(),
    });

    value = signal(0);

    setup() {
        const intervalId = setInterval(() => {
            this.value.set(this.value() + this.props.increment);
        }, 1000);
        onCleanup(() => clearInterval(intervalId));
    }
}
