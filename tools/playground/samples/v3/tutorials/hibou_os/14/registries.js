import { Registry, t } from "@odoo/owl";

export const menuItemRegistry = new Registry({
    name: "menuItem",
    validation: t.object({
        name: t.string(),
        icon: t.string(),
        window: t.component(),
        width: t.number().optional(),
        height: t.number().optional(),
    }),
});

export const systrayItemRegistry = new Registry({
    name: "systrayItem",
});

export const pluginRegistry = new Registry({
    name: "plugin",
});
