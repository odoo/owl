import { signal, onCleanup } from "@odoo/owl";

export class Clock {
    static template = "hibou.Clock";

    time = signal("");

    setup() {
        const updateTime = () => {
            this.time.set(new Date().toLocaleTimeString());
        };
        updateTime();
        const intervalId = setInterval(updateTime, 1000);
        onCleanup(() => clearInterval(intervalId));
    }
}
