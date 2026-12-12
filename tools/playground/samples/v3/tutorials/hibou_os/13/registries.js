import { Registry, t } from "@odoo/owl";

export const menuItemRegistry = new Registry({
    name: "menuItem",
    validation: t.object({
        name: t.string(),
        icon: t.string(),
        window: t.component(),
    }),
});

export const systrayItemRegistry = new Registry({
    name: "systrayItem",
});

export const pluginRegistry = new Registry({
    name: "plugin",
});
