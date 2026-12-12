import { effect } from "@odoo/owl";

export function useAutofocus(ref) {
    effect(() => {
        ref()?.focus();
    });
}
