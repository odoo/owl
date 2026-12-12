## Owning a timer

A timer belongs to the instance that starts it. Start it in `setup()` and
register the matching cleanup there too. Owl calls the cleanup when the
instance is destroyed, even if its template never reached the document.

Create a `Timer` component in `timer.js` with a `value` signal starting at
zero and a numeric `increment` prop. Every second, add the current increment
to the value. In `main.js`, display two timers with increments of 1 and 2.

### Hints

```js
import { onCleanup } from "@odoo/owl";

class Timer {
    setup() {
        const id = setInterval(() => this.tick(), 1000);
        onCleanup(() => clearInterval(id));
    }
}
```

## Bonus Exercises

- Add a "Pause / Resume" button that stops and restarts the interval.
- Add a "Reset" button that sets the value back to 0.
- Create a `Clock` component that displays the current time (`HH:MM:SS`),
  updated every second.
