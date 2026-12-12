const withVersion = (version, files) => {
  const filesWithVersionPath = Object.entries(files).map(([name, path]) => [name, `${version}/${path}`]);
  return Object.fromEntries(filesWithVersionPath);
}

function helloWorld(version) {
  const legacy = version === "v2";
  return `import { ${legacy ? "Component, " : ""}mount, xml } from "@odoo/owl";

class Root${legacy ? " extends Component" : ""} {
    static template = xml\`<div>Hello Owl!</div>\`;
}

mount(Root, document.body, { templates: TEMPLATES, dev: true });
`;
}

const EXAMPLES_V4 = [
  { id: "hello_world", category: "Examples", description: "Hello World", files: {} },
  {
    id: "sub_component",
    category: "Examples",
    description: "Sub-component",
    files: { "main.js": "sub_component/main.js" },
  },
  {
    id: "props",
    category: "Examples",
    description: "Props and validation",
    files: {
      "main.js": "props/main.js",
      "main.css": "props/main.css",
      "product_card.js": "props/product_card.js",
      "product_card.xml": "props/product_card.xml",
    },
  },
  {
    id: "list_reactivity",
    category: "Examples",
    description: "Reactive list (proxy + computed)",
    files: { "main.js": "list_reactivity/main.js" },
  },
  {
    id: "form_binding",
    category: "Examples",
    description: "Form binding (t-model)",
    files: {
      "main.js": "form_binding/main.js",
      "main.xml": "form_binding/main.xml",
    },
  },
  {
    id: "dom_ref",
    category: "Examples",
    description: "DOM access (t-ref)",
    files: { "main.js": "dom_ref/main.js" },
  },
  {
    id: "slots",
    category: "Examples",
    description: "Slots (default + named)",
    files: {
      "dialog.css": "slots/dialog.css",
      "dialog.js": "slots/dialog.js",
      "dialog.xml": "slots/dialog.xml",
      "main.js": "slots/main.js",
    },
  },
  {
    id: "plugins",
    category: "Examples",
    description: "One clock, two views",
    files: { "main.js": "plugins/main.js" },
  },
  {
    id: "async_suspense",
    category: "Examples",
    description: "Async computed and Loading",
    files: { "main.js": "async_suspense/main.js" },
  },
  // NOTE: the "kanban_board" and "web_client" demos are not ready yet, so they
  // are temporarily hidden from the playground selector. The sample code still
  // lives under samples/ — re-enable these entries once the demos are polished.
  // {
  //   id: "kanban_board",
  //   category: "Demos",
  //   description: "Kanban Board",
  //   files: {
  //     "main.js": "kanban_board/main.js",
  //     "main.xml": "kanban_board/main.xml",
  //     "main.css": "kanban_board/main.css",
  //   },
  // },
  // {
  //   id: "web_client",
  //   category: "Demos",
  //   description: "Web Client",
  //   files: {
  //     "readme.md": "web_client/readme.md",
  //     "core/orm.js": "web_client/core/orm.js",
  //     "core/rpc.js": "web_client/core/rpc.js",
  //     "web_client/action_plugin.js": "web_client/web_client/action_plugin.js",
  //     "core/notification_plugin.js": "web_client/core/notification_plugin.js",
  //     "core/notification_container.js": "web_client/core/notification_container.js",
  //     "core/notification_container.css": "web_client/core/notification_container.css",
  //     "web_client/navbar.js": "web_client/web_client/navbar.js",
  //     "web_client/navbar.xml": "web_client/web_client/navbar.xml",
  //     "web_client/navbar.css": "web_client/web_client/navbar.css",
  //     "web_client/menu_plugin.js": "web_client/web_client/menu_plugin.js",
  //     "web_client/web_client.js": "web_client/web_client/web_client.js",
  //     "web_client/web_client.xml": "web_client/web_client/web_client.xml",
  //     "views/controlpanel.js": "web_client/views/controlpanel.js",
  //     "views/controlpanel.xml": "web_client/views/controlpanel.xml",
  //     "views/list_view.js": "web_client/views/list_view.js",
  //     "views/list_view.xml": "web_client/views/list_view.xml",
  //     "views/form_view.js": "web_client/views/form_view.js",
  //     "views/form_view.xml": "web_client/views/form_view.xml",
  //     "discuss/discuss.js": "web_client/discuss/discuss.js",
  //     "discuss/discuss.xml": "web_client/discuss/discuss.xml",
  //     "main.js": "web_client/main.js",
  //   },
  // },
];

const EXAMPLES_V2 = [
  { id: "hello_world", category: "Examples", description: "Hello World", files: {} },

  {
    id: "components",
    category: "Examples",
    description: "Components",
    files: {
      "main.js": "components/main.js",
      "main.xml": "components/main.xml",
      "main.css": "components/main.css",
    },
  },
  {
    id: "form",
    category: "Examples",
    description: "Form Input Bindings",
    files: {
      "main.js": "form/main.js",
      "main.xml": "form/main.xml",
    },
  },
  {
    id: "single_file_component",
    category: "Examples",
    description: "Inline templates",
    files: {
      "main.js": "single_file_component/main.js",
    },
  },
  {
    id: "lifecycle_demo",
    category: "Examples",
    description: "Lifecycle demo",
    files: {
      "main.js": "lifecycle_demo/main.js",
      "main.xml": "lifecycle_demo/main.xml",
      "main.css": "lifecycle_demo/main.css",
    },
  },
  {
    id: "custom_hooks",
    category: "Examples",
    description: "Customized hook",
    files: {
      "main.js": "custom_hooks/main.js",
      "main.xml": "custom_hooks/main.xml",
      "main.css": "custom_hooks/main.css",
    },
  },
  {
    id: "todo_app",
    category: "Examples",
    description: "Todo List App (with reactivity)",
    files: {
      "main.js": "todo_app/main.js",
      "main.xml": "todo_app/main.xml",
      "main.css": "todo_app/main.css",
    },
  },
  {
    id: "responsive_app",
    category: "Examples",
    description: "Responsive app",
    files: {
      "main.js": "responsive_app/main.js",
      "main.xml": "responsive_app/main.xml",
      "main.css": "responsive_app/main.css",
    },
  },
  {
    id: "slots",
    category: "Examples",
    description: "Slots And Generic Components",
    files: {
      "main.js": "slots/main.js",
      "main.xml": "slots/main.xml",
      "main.css": "slots/main.css",
    },
  },
  {
    id: "window_manager",
    category: "Examples",
    description: "Window Management System",
    files: {
      "main.js": "window_manager/main.js",
      "main.xml": "window_manager/main.xml",
      "main.css": "window_manager/main.css",
    },
  },
  {
    id: "benchmark",
    category: "Examples",
    description: "Benchmark example",
    files: {
      "main.js": "benchmark/main.js",
      "main.xml": "benchmark/main.xml",
      "main.css": "benchmark/main.css",
    },
  },
];

const TUTORIALS_V4 = [
  {
    id: "getting_started",
    name: "Getting Started",
    description: "Getting Started",
    summary: "Learn Owl fundamentals step by step",
    difficulty: 1,
    steps: [
      {
        title: "A simple counter",
        files: {
          "readme.md": "tutorials/getting_started/1/readme.md",
          "main.js": "tutorials/getting_started/1/main.js",
        },
        solution: {
          "main.js": "tutorials/getting_started/1/main_solution.js",
        },
      },
      {
        title: "Sub component",
        files: {
          "readme.md": "tutorials/getting_started/2/readme.md",
          "main.js": "tutorials/getting_started/1/main_solution.js",
        },
        solution: {
          "counter.js": "tutorials/getting_started/2/counter_solution.js",
          "counter.xml": "tutorials/getting_started/2/counter.xml",
          "counter.css": "tutorials/getting_started/2/counter.css",
          "main.js": "tutorials/getting_started/2/main.js",
        },
      },
      {
        title: "Props and props validation",
        files: {
          "readme.md": "tutorials/getting_started/3/readme.md",
          "main.js": "tutorials/getting_started/3/main.js",
        },
        solution: {
          "main.js": "tutorials/getting_started/3/main_solution.js",
          "product_card.js": "tutorials/getting_started/3/product_card.js",
          "product_card.css": "tutorials/getting_started/3/product_card.css",
        },
      },
      {
        title: "Signals, computed values and t-model",
        files: {
          "readme.md": "tutorials/getting_started/4/readme.md",
          "main.js": "tutorials/getting_started/4/main.js",
        },
        solution: {
          "main.js": "tutorials/getting_started/4/main_solution.js",
          "main.css": "tutorials/getting_started/4/main.css",
        },
      },
      {
        title: "Lifecycle hooks",
        files: {
          "readme.md": "tutorials/getting_started/5/readme.md",
          "main.js": "tutorials/getting_started/5/main.js",
        },
        solution: {
          "main.js": "tutorials/getting_started/5/main_solution.js",
          "timer.js": "tutorials/getting_started/5/timer.js",
          "timer.css": "tutorials/getting_started/5/timer.css",
        },
      },
    ],
  },
  {
    id: "todo_list",
    name: "Todo List",
    description: "Todo List",
    summary: "Build a complete todo app with Owl",
    difficulty: 2,
    steps: [
      {
        title: "Rendering a list of components",
        files: {
          "readme.md": "tutorials/todo_list/1/readme.md",
          "main.js": "tutorials/todo_list/1/main.js",
          "todo_list/todo_list.js": "tutorials/todo_list/1/todo_list.js",
          "todo_list/todo_list.xml": "tutorials/todo_list/1/todo_list.xml",
        },
        solution: {
          "todo_list/todo_list.js": "tutorials/todo_list/1/todo_list_solution.js",
          "todo_list/todo_list.xml": "tutorials/todo_list/1/todo_list_solution.xml",
          "todo_list/todo_item.js": "tutorials/todo_list/1/todo_item.js",
          "todo_list/todo_item.xml": "tutorials/todo_list/1/todo_item.xml",
        },
      },
      {
        title: "Adding new Todos",
        files: {
          "readme.md": "tutorials/todo_list/2/readme.md",
          "main.js": "tutorials/todo_list/1/main.js",
          "todo_list/todo_list.js": "tutorials/todo_list/1/todo_list_solution.js",
          "todo_list/todo_list.xml": "tutorials/todo_list/1/todo_list_solution.xml",
          "todo_list/todo_item.js": "tutorials/todo_list/1/todo_item.js",
          "todo_list/todo_item.xml": "tutorials/todo_list/1/todo_item.xml",
        },
        solution: {
          "todo_list/todo_list.js": "tutorials/todo_list/2/todo_list_solution.js",
          "todo_list/todo_list.xml": "tutorials/todo_list/2/todo_list_solution.xml",
        },
      },
      {
        title: "Styling the Todo List",
        files: {
          "readme.md": "tutorials/todo_list/3/readme.md",
          "main.js": "tutorials/todo_list/1/main.js",
          "todo_list/todo_list.js": "tutorials/todo_list/2/todo_list_solution.js",
          "todo_list/todo_list.xml": "tutorials/todo_list/2/todo_list_solution.xml",
          "todo_list/todo_item.js": "tutorials/todo_list/1/todo_item.js",
          "todo_list/todo_item.xml": "tutorials/todo_list/1/todo_item.xml",
        },
        solution: {
          "todo_list/todo_list.xml": "tutorials/todo_list/3/todo_list_solution.xml",
          "todo_list/todo_list.css": "tutorials/todo_list/3/todo_list.css",
          "todo_list/todo_item.xml": "tutorials/todo_list/3/todo_item_solution.xml",
          "todo_list/todo_item.css": "tutorials/todo_list/3/todo_item.css",
        },
      },
      {
        title: "Focus the input",
        files: {
          "readme.md": "tutorials/todo_list/4/readme.md",
          "main.js": "tutorials/todo_list/1/main.js",
          "todo_list/todo_list.js": "tutorials/todo_list/2/todo_list_solution.js",
          "todo_list/todo_list.xml": "tutorials/todo_list/3/todo_list_solution.xml",
          "todo_list/todo_list.css": "tutorials/todo_list/3/todo_list.css",
          "todo_list/todo_item.js": "tutorials/todo_list/1/todo_item.js",
          "todo_list/todo_item.xml": "tutorials/todo_list/3/todo_item_solution.xml",
          "todo_list/todo_item.css": "tutorials/todo_list/3/todo_item.css",
        },
        solution: {
          "todo_list/todo_list.js": "tutorials/todo_list/4/todo_list_solution.js",
          "todo_list/todo_list.xml": "tutorials/todo_list/4/todo_list_solution.xml",
          "todo_list/utils.js": "tutorials/todo_list/4/utils.js",
        },
      },
      {
        title: "Toggle todo completion",
        files: {
          "readme.md": "tutorials/todo_list/5/readme.md",
          "main.js": "tutorials/todo_list/1/main.js",
          "todo_list/todo_list.js": "tutorials/todo_list/4/todo_list_solution.js",
          "todo_list/todo_list.xml": "tutorials/todo_list/4/todo_list_solution.xml",
          "todo_list/todo_list.css": "tutorials/todo_list/3/todo_list.css",
          "todo_list/todo_item.js": "tutorials/todo_list/1/todo_item.js",
          "todo_list/todo_item.xml": "tutorials/todo_list/3/todo_item_solution.xml",
          "todo_list/todo_item.css": "tutorials/todo_list/3/todo_item.css",
          "todo_list/utils.js": "tutorials/todo_list/4/utils.js",
        },
        solution: {
          "todo_list/todo_list.js": "tutorials/todo_list/5/todo_list_solution.js",
          "todo_list/todo_item.js": "tutorials/todo_list/5/todo_item_solution.js",
          "todo_list/todo_item.xml": "tutorials/todo_list/5/todo_item_solution.xml",
        },
      },
      {
        title: "Reacting to data changes",
        files: {
          "readme.md": "tutorials/todo_list/6/readme.md",
          "main.js": "tutorials/todo_list/1/main.js",
          "todo_list/todo_list.js": "tutorials/todo_list/5/todo_list_solution.js",
          "todo_list/todo_list.xml": "tutorials/todo_list/4/todo_list_solution.xml",
          "todo_list/todo_list.css": "tutorials/todo_list/3/todo_list.css",
          "todo_list/todo_item.js": "tutorials/todo_list/5/todo_item_solution.js",
          "todo_list/todo_item.xml": "tutorials/todo_list/5/todo_item_solution.xml",
          "todo_list/todo_item.css": "tutorials/todo_list/3/todo_item.css",
          "todo_list/utils.js": "tutorials/todo_list/4/utils.js",
        },
        solution: {
          "todo_list/todo_list.js": "tutorials/todo_list/6/todo_list_solution.js",
        },
      },
      {
        title: "Deleting todos",
        files: {
          "readme.md": "tutorials/todo_list/7/readme.md",
          "main.js": "tutorials/todo_list/1/main.js",
          "todo_list/todo_list.js": "tutorials/todo_list/6/todo_list_solution.js",
          "todo_list/todo_list.xml": "tutorials/todo_list/4/todo_list_solution.xml",
          "todo_list/todo_list.css": "tutorials/todo_list/3/todo_list.css",
          "todo_list/todo_item.js": "tutorials/todo_list/5/todo_item_solution.js",
          "todo_list/todo_item.xml": "tutorials/todo_list/5/todo_item_solution.xml",
          "todo_list/todo_item.css": "tutorials/todo_list/3/todo_item.css",
          "todo_list/utils.js": "tutorials/todo_list/4/utils.js",
        },
        solution: {
          "todo_list/todo_list.js": "tutorials/todo_list/7/todo_list_solution.js",
          "todo_list/todo_list.xml": "tutorials/todo_list/7/todo_list_solution.xml",
          "todo_list/todo_item.js": "tutorials/todo_list/7/todo_item_solution.js",
          "todo_list/todo_item.xml": "tutorials/todo_list/7/todo_item_solution.xml",
          "todo_list/todo_item.css": "tutorials/todo_list/7/todo_item_solution.css",
        },
      },
      {
        title: "Separating business logic from UI",
        files: {
          "readme.md": "tutorials/todo_list/8/readme.md",
          "main.js": "tutorials/todo_list/1/main.js",
          "todo_list/todo_list.js": "tutorials/todo_list/7/todo_list_solution.js",
          "todo_list/todo_list.xml": "tutorials/todo_list/7/todo_list_solution.xml",
          "todo_list/todo_list.css": "tutorials/todo_list/3/todo_list.css",
          "todo_list/todo_item.js": "tutorials/todo_list/7/todo_item_solution.js",
          "todo_list/todo_item.xml": "tutorials/todo_list/7/todo_item_solution.xml",
          "todo_list/todo_item.css": "tutorials/todo_list/7/todo_item_solution.css",
          "todo_list/utils.js": "tutorials/todo_list/4/utils.js",
        },
        solution: {
          "todo_list/todo_list.js": "tutorials/todo_list/8/todo_list_solution.js",
          "todo_list/todo_list.xml": "tutorials/todo_list/8/todo_list_solution.xml",
          "todo_list/todo_item.js": "tutorials/todo_list/8/todo_item_solution.js",
          "todo_list/todo_item.xml": "tutorials/todo_list/8/todo_item_solution.xml",
          "todo_list/todo_list_plugin.js": "tutorials/todo_list/8/todo_list_plugin.js",
        },
      },
      {
        title: "Computed values",
        files: {
          "readme.md": "tutorials/todo_list/9/readme.md",
          "main.js": "tutorials/todo_list/1/main.js",
          "todo_list/todo_list.js": "tutorials/todo_list/8/todo_list_solution.js",
          "todo_list/todo_list.xml": "tutorials/todo_list/8/todo_list_solution.xml",
          "todo_list/todo_list.css": "tutorials/todo_list/3/todo_list.css",
          "todo_list/todo_list_plugin.js": "tutorials/todo_list/8/todo_list_plugin.js",
          "todo_list/todo_item.js": "tutorials/todo_list/8/todo_item_solution.js",
          "todo_list/todo_item.xml": "tutorials/todo_list/8/todo_item_solution.xml",
          "todo_list/todo_item.css": "tutorials/todo_list/7/todo_item_solution.css",
          "todo_list/utils.js": "tutorials/todo_list/4/utils.js",
        },
        solution: {
          "todo_list/todo_list.xml": "tutorials/todo_list/9/todo_list_solution.xml",
          "todo_list/todo_list.css": "tutorials/todo_list/9/todo_list.css",
          "todo_list/todo_list_plugin.js": "tutorials/todo_list/9/todo_list_plugin_solution.js",
        },
      },
      {
        title: "Persisting data",
        files: {
          "readme.md": "tutorials/todo_list/10/readme.md",
          "main.js": "tutorials/todo_list/1/main.js",
          "todo_list/todo_list.js": "tutorials/todo_list/8/todo_list_solution.js",
          "todo_list/todo_list.xml": "tutorials/todo_list/9/todo_list_solution.xml",
          "todo_list/todo_list.css": "tutorials/todo_list/9/todo_list.css",
          "todo_list/todo_list_plugin.js": "tutorials/todo_list/9/todo_list_plugin_solution.js",
          "todo_list/todo_item.js": "tutorials/todo_list/8/todo_item_solution.js",
          "todo_list/todo_item.xml": "tutorials/todo_list/8/todo_item_solution.xml",
          "todo_list/todo_item.css": "tutorials/todo_list/7/todo_item_solution.css",
          "todo_list/utils.js": "tutorials/todo_list/4/utils.js",
        },
        solution: {
          "main.js": "tutorials/todo_list/10/main_solution.js",
          "todo_list/todo_list.js": "tutorials/todo_list/10/todo_list_solution.js",
          "todo_list/todo_list_plugin.js": "tutorials/todo_list/10/todo_list_plugin_solution.js",
          "storage_plugin.js": "tutorials/todo_list/10/storage_plugin.js",
        },
      },
      {
        title: "Proxies vs signals",
        files: {
          "readme.md": "tutorials/todo_list/11/readme.md",
          "main.js": "tutorials/todo_list/10/main_solution.js",
          "todo_list/todo_list.js": "tutorials/todo_list/8/todo_list_solution.js",
          "todo_list/todo_list.xml": "tutorials/todo_list/9/todo_list_solution.xml",
          "todo_list/todo_list.css": "tutorials/todo_list/9/todo_list.css",
          "todo_list/todo_list_plugin.js": "tutorials/todo_list/10/todo_list_plugin_solution.js",
          "todo_list/todo_item.js": "tutorials/todo_list/8/todo_item_solution.js",
          "todo_list/todo_item.xml": "tutorials/todo_list/8/todo_item_solution.xml",
          "todo_list/todo_item.css": "tutorials/todo_list/7/todo_item_solution.css",
          "todo_list/utils.js": "tutorials/todo_list/4/utils.js",
          "storage_plugin.js": "tutorials/todo_list/10/storage_plugin.js",
        },
        solution: {
          "todo_list/todo_list.js": "tutorials/todo_list/11/todo_list_solution.js",
          "todo_list/todo_list.xml": "tutorials/todo_list/11/todo_list_solution.xml",
          "todo_list/todo_list.css": "tutorials/todo_list/11/todo_list_solution.css",
        },
      },
    ],
  },
  {
    id: "hibou_os",
    name: "Hibou OS",
    description: "Hibou OS",
    summary: "Build a mini desktop environment",
    difficulty: 3,
    steps: [
      {
        title: "Setting the stage",
        files: {
          "readme.md": "tutorials/hibou_os/1/readme.md",
          "main.js": "tutorials/hibou_os/1/main.js",
          "core/hibou.js": "tutorials/hibou_os/1/hibou.js",
          "core/hibou.xml": "tutorials/hibou_os/1/hibou.xml",
        },
        solution: {
          "core/hibou.js": "tutorials/hibou_os/1/hibou_solution.js",
          "core/hibou.xml": "tutorials/hibou_os/1/hibou_solution.xml",
          "core/hibou.css": "tutorials/hibou_os/1/hibou_solution.css",
          "core/taskbar.js": "tutorials/hibou_os/1/taskbar.js",
          "core/taskbar.xml": "tutorials/hibou_os/1/taskbar.xml",
          "core/taskbar.css": "tutorials/hibou_os/1/taskbar.css",
        },
      },
      {
        title: "The System Tray Clock",
        files: {
          "readme.md": "tutorials/hibou_os/2/readme.md",
          "main.js": "tutorials/hibou_os/1/main.js",
          "core/hibou.js": "tutorials/hibou_os/1/hibou_solution.js",
          "core/hibou.xml": "tutorials/hibou_os/1/hibou_solution.xml",
          "core/hibou.css": "tutorials/hibou_os/1/hibou_solution.css",
          "core/taskbar.js": "tutorials/hibou_os/1/taskbar.js",
          "core/taskbar.xml": "tutorials/hibou_os/1/taskbar.xml",
          "core/taskbar.css": "tutorials/hibou_os/1/taskbar.css",
        },
        solution: {
          "core/taskbar.js": "tutorials/hibou_os/2/taskbar_solution.js",
          "core/taskbar.xml": "tutorials/hibou_os/2/taskbar_solution.xml",
          "core/taskbar.css": "tutorials/hibou_os/2/taskbar_solution.css",
          "core/clock.js": "tutorials/hibou_os/2/clock.js",
          "core/clock.xml": "tutorials/hibou_os/2/clock.xml",
        },
      },
      {
        title: "The Window Component",
        files: {
          "readme.md": "tutorials/hibou_os/3/readme.md",
          "main.js": "tutorials/hibou_os/1/main.js",
          "core/hibou.js": "tutorials/hibou_os/1/hibou_solution.js",
          "core/hibou.xml": "tutorials/hibou_os/1/hibou_solution.xml",
          "core/hibou.css": "tutorials/hibou_os/1/hibou_solution.css",
          "core/taskbar.js": "tutorials/hibou_os/2/taskbar_solution.js",
          "core/taskbar.xml": "tutorials/hibou_os/2/taskbar_solution.xml",
          "core/taskbar.css": "tutorials/hibou_os/2/taskbar_solution.css",
          "core/clock.js": "tutorials/hibou_os/2/clock.js",
          "core/clock.xml": "tutorials/hibou_os/2/clock.xml",
        },
        solution: {
          "core/hibou.js": "tutorials/hibou_os/3/hibou_solution.js",
          "core/hibou.xml": "tutorials/hibou_os/3/hibou_solution.xml",
          "core/window.js": "tutorials/hibou_os/3/window.js",
          "core/window.xml": "tutorials/hibou_os/3/window.xml",
          "core/window.css": "tutorials/hibou_os/3/window.css",
        },
      },
      {
        title: "Opening a second window",
        files: {
          "readme.md": "tutorials/hibou_os/4/readme.md",
          "main.js": "tutorials/hibou_os/1/main.js",
          "core/hibou.js": "tutorials/hibou_os/3/hibou_solution.js",
          "core/hibou.xml": "tutorials/hibou_os/3/hibou_solution.xml",
          "core/hibou.css": "tutorials/hibou_os/1/hibou_solution.css",
          "core/taskbar.js": "tutorials/hibou_os/2/taskbar_solution.js",
          "core/taskbar.xml": "tutorials/hibou_os/2/taskbar_solution.xml",
          "core/taskbar.css": "tutorials/hibou_os/2/taskbar_solution.css",
          "core/clock.js": "tutorials/hibou_os/2/clock.js",
          "core/clock.xml": "tutorials/hibou_os/2/clock.xml",
          "core/window.js": "tutorials/hibou_os/3/window.js",
          "core/window.xml": "tutorials/hibou_os/3/window.xml",
          "core/window.css": "tutorials/hibou_os/3/window.css",
        },
        solution: {
          "core/hibou.js": "tutorials/hibou_os/4/hibou_solution.js",
          "core/hibou.xml": "tutorials/hibou_os/4/hibou_solution.xml",
          "core/taskbar.js": "tutorials/hibou_os/4/taskbar_solution.js",
          "core/taskbar.xml": "tutorials/hibou_os/4/taskbar_solution.xml",
          "core/window.js": "tutorials/hibou_os/4/window.js",
          "core/window.xml": "tutorials/hibou_os/4/window.xml",
        },
      },
      {
        title: "The Window Manager Plugin",
        files: {
          "readme.md": "tutorials/hibou_os/5/readme.md",
          "main.js": "tutorials/hibou_os/1/main.js",
          "core/hibou.js": "tutorials/hibou_os/4/hibou_solution.js",
          "core/hibou.xml": "tutorials/hibou_os/4/hibou_solution.xml",
          "core/hibou.css": "tutorials/hibou_os/1/hibou_solution.css",
          "core/taskbar.js": "tutorials/hibou_os/4/taskbar_solution.js",
          "core/taskbar.xml": "tutorials/hibou_os/4/taskbar_solution.xml",
          "core/taskbar.css": "tutorials/hibou_os/2/taskbar_solution.css",
          "core/clock.js": "tutorials/hibou_os/2/clock.js",
          "core/clock.xml": "tutorials/hibou_os/2/clock.xml",
          "core/window.js": "tutorials/hibou_os/4/window.js",
          "core/window.xml": "tutorials/hibou_os/4/window.xml",
          "core/window.css": "tutorials/hibou_os/3/window.css",
        },
        solution: {
          "core/hibou.js": "tutorials/hibou_os/5/hibou_solution.js",
          "core/hibou.xml": "tutorials/hibou_os/5/hibou_solution.xml",
          "core/taskbar.js": "tutorials/hibou_os/5/taskbar_solution.js",
          "core/taskbar.xml": "tutorials/hibou_os/5/taskbar_solution.xml",
          "core/window_manager_plugin.js": "tutorials/hibou_os/5/window_manager_plugin.js",
          "core/managed_window.js": "tutorials/hibou_os/5/managed_window.js",
          "core/managed_window.xml": "tutorials/hibou_os/5/managed_window.xml",
          "core/hello_app.js": "tutorials/hibou_os/5/hello_app.js",
        },
      },
      {
        title: "Tidying up: extracting window logic",
        files: {
          "readme.md": "tutorials/hibou_os/6/readme.md",
          "main.js": "tutorials/hibou_os/1/main.js",
          "core/hibou.js": "tutorials/hibou_os/5/hibou_solution.js",
          "core/hibou.xml": "tutorials/hibou_os/5/hibou_solution.xml",
          "core/hibou.css": "tutorials/hibou_os/1/hibou_solution.css",
          "core/taskbar.js": "tutorials/hibou_os/5/taskbar_solution.js",
          "core/taskbar.xml": "tutorials/hibou_os/5/taskbar_solution.xml",
          "core/taskbar.css": "tutorials/hibou_os/2/taskbar_solution.css",
          "core/clock.js": "tutorials/hibou_os/2/clock.js",
          "core/clock.xml": "tutorials/hibou_os/2/clock.xml",
          "core/window.js": "tutorials/hibou_os/4/window.js",
          "core/window.xml": "tutorials/hibou_os/4/window.xml",
          "core/window.css": "tutorials/hibou_os/3/window.css",
          "core/window_manager_plugin.js": "tutorials/hibou_os/5/window_manager_plugin.js",
          "core/managed_window.js": "tutorials/hibou_os/5/managed_window.js",
          "core/managed_window.xml": "tutorials/hibou_os/5/managed_window.xml",
          "core/hello_app.js": "tutorials/hibou_os/5/hello_app.js",
        },
        solution: {
          "core/hibou.js": "tutorials/hibou_os/6/hibou_solution.js",
          "core/hibou.xml": "tutorials/hibou_os/6/hibou_solution.xml",
          "core/taskbar.js": "tutorials/hibou_os/6/taskbar_solution.js",
          "core/window.js": null,
          "core/window.xml": null,
          "core/window.css": null,
          "core/window_manager_plugin.js": null,
          "core/managed_window.js": null,
          "core/managed_window.xml": null,
          "core/window/window.js": "tutorials/hibou_os/4/window.js",
          "core/window/window.xml": "tutorials/hibou_os/4/window.xml",
          "core/window/window.css": "tutorials/hibou_os/3/window.css",
          "core/window/window_manager_plugin.js": "tutorials/hibou_os/5/window_manager_plugin.js",
          "core/window/managed_window.js": "tutorials/hibou_os/5/managed_window.js",
          "core/window/managed_window.xml": "tutorials/hibou_os/5/managed_window.xml",
          "core/window/window_manager.js": "tutorials/hibou_os/6/window_manager.js",
          "core/window/window_manager.xml": "tutorials/hibou_os/6/window_manager.xml",
        },
      },
      {
        title: "Tidying up: apps",
        files: {
          "readme.md": "tutorials/hibou_os/7/readme.md",
          "main.js": "tutorials/hibou_os/1/main.js",
          "core/hibou.js": "tutorials/hibou_os/6/hibou_solution.js",
          "core/hibou.xml": "tutorials/hibou_os/6/hibou_solution.xml",
          "core/hibou.css": "tutorials/hibou_os/1/hibou_solution.css",
          "core/taskbar.js": "tutorials/hibou_os/6/taskbar_solution.js",
          "core/taskbar.xml": "tutorials/hibou_os/5/taskbar_solution.xml",
          "core/taskbar.css": "tutorials/hibou_os/2/taskbar_solution.css",
          "core/clock.js": "tutorials/hibou_os/2/clock.js",
          "core/clock.xml": "tutorials/hibou_os/2/clock.xml",
          "core/hello_app.js": "tutorials/hibou_os/5/hello_app.js",
          "core/window/window.js": "tutorials/hibou_os/4/window.js",
          "core/window/window.xml": "tutorials/hibou_os/4/window.xml",
          "core/window/window.css": "tutorials/hibou_os/3/window.css",
          "core/window/window_manager_plugin.js": "tutorials/hibou_os/5/window_manager_plugin.js",
          "core/window/managed_window.js": "tutorials/hibou_os/5/managed_window.js",
          "core/window/managed_window.xml": "tutorials/hibou_os/5/managed_window.xml",
          "core/window/window_manager.js": "tutorials/hibou_os/6/window_manager.js",
          "core/window/window_manager.xml": "tutorials/hibou_os/6/window_manager.xml",
        },
        solution: {
          "main.js": "tutorials/hibou_os/7/main_solution.js",
          "core/hibou.js": "tutorials/hibou_os/7/hibou_solution.js",
          "core/hibou.xml": "tutorials/hibou_os/7/hibou_solution.xml",
          "core/taskbar.js": "tutorials/hibou_os/7/taskbar_solution.js",
          "core/taskbar.xml": "tutorials/hibou_os/7/taskbar_solution.xml",
          "core/clock.js": null,
          "core/clock.xml": null,
          "core/hello_app.js": null,
          "apps/clock/index.js": "tutorials/hibou_os/7/clock_index.js",
          "apps/clock/clock_app.js": "tutorials/hibou_os/5/clock_app.js",
          "apps/clock/clock_app.xml": "tutorials/hibou_os/5/clock_app.xml",
          "apps/clock/clock_systray.js": "tutorials/hibou_os/2/clock.js",
          "apps/clock/clock_systray.xml": "tutorials/hibou_os/2/clock.xml",
          "apps/notepad/index.js": "tutorials/hibou_os/7/notepad_index.js",
          "apps/notepad/notepad_app.js": "tutorials/hibou_os/7/notepad_app.js",
          "apps/notepad/notepad_app.css": "tutorials/hibou_os/7/notepad_app.css",
          "apps/calculator/index.js": "tutorials/hibou_os/7/calculator_index.js",
          "apps/calculator/calculator_app.js": "tutorials/hibou_os/7/calculator_app.js",
          "apps/calculator/calculator_app.css": "tutorials/hibou_os/7/calculator_app.css",
        },
      },
      {
        title: "Window z-index management",
        files: {
          "readme.md": "tutorials/hibou_os/8/readme.md",
          "main.js": "tutorials/hibou_os/7/main_solution.js",
          "core/hibou.js": "tutorials/hibou_os/7/hibou_solution.js",
          "core/hibou.xml": "tutorials/hibou_os/7/hibou_solution.xml",
          "core/hibou.css": "tutorials/hibou_os/1/hibou_solution.css",
          "core/taskbar.js": "tutorials/hibou_os/7/taskbar_solution.js",
          "core/taskbar.xml": "tutorials/hibou_os/7/taskbar_solution.xml",
          "core/taskbar.css": "tutorials/hibou_os/2/taskbar_solution.css",
          "core/window/window.js": "tutorials/hibou_os/4/window.js",
          "core/window/window.xml": "tutorials/hibou_os/4/window.xml",
          "core/window/window.css": "tutorials/hibou_os/3/window.css",
          "core/window/window_manager_plugin.js": "tutorials/hibou_os/5/window_manager_plugin.js",
          "core/window/managed_window.js": "tutorials/hibou_os/5/managed_window.js",
          "core/window/managed_window.xml": "tutorials/hibou_os/5/managed_window.xml",
          "core/window/window_manager.js": "tutorials/hibou_os/6/window_manager.js",
          "core/window/window_manager.xml": "tutorials/hibou_os/6/window_manager.xml",
          "apps/clock/index.js": "tutorials/hibou_os/7/clock_index.js",
          "apps/clock/clock_app.js": "tutorials/hibou_os/5/clock_app.js",
          "apps/clock/clock_app.xml": "tutorials/hibou_os/5/clock_app.xml",
          "apps/clock/clock_systray.js": "tutorials/hibou_os/2/clock.js",
          "apps/clock/clock_systray.xml": "tutorials/hibou_os/2/clock.xml",
          "apps/notepad/index.js": "tutorials/hibou_os/7/notepad_index.js",
          "apps/notepad/notepad_app.js": "tutorials/hibou_os/7/notepad_app.js",
          "apps/notepad/notepad_app.css": "tutorials/hibou_os/7/notepad_app.css",
          "apps/calculator/index.js": "tutorials/hibou_os/7/calculator_index.js",
          "apps/calculator/calculator_app.js": "tutorials/hibou_os/7/calculator_app.js",
          "apps/calculator/calculator_app.css": "tutorials/hibou_os/7/calculator_app.css",
        },
        solution: {
          "core/window/window_manager_plugin.js": "tutorials/hibou_os/8/window_manager_plugin.js",
          "core/window/window.js": "tutorials/hibou_os/8/window.js",
          "core/window/window.xml": "tutorials/hibou_os/8/window.xml",
          "core/window/managed_window.xml": "tutorials/hibou_os/8/managed_window.xml",
        },
      },
      {
        title: "Simplifying: merging window components",
        files: {
          "readme.md": "tutorials/hibou_os/9/readme.md",
          "main.js": "tutorials/hibou_os/7/main_solution.js",
          "core/hibou.js": "tutorials/hibou_os/7/hibou_solution.js",
          "core/hibou.xml": "tutorials/hibou_os/7/hibou_solution.xml",
          "core/hibou.css": "tutorials/hibou_os/1/hibou_solution.css",
          "core/taskbar.js": "tutorials/hibou_os/7/taskbar_solution.js",
          "core/taskbar.xml": "tutorials/hibou_os/7/taskbar_solution.xml",
          "core/taskbar.css": "tutorials/hibou_os/2/taskbar_solution.css",
          "core/window/window.js": "tutorials/hibou_os/8/window.js",
          "core/window/window.xml": "tutorials/hibou_os/8/window.xml",
          "core/window/window.css": "tutorials/hibou_os/3/window.css",
          "core/window/window_manager_plugin.js": "tutorials/hibou_os/8/window_manager_plugin.js",
          "core/window/managed_window.js": "tutorials/hibou_os/5/managed_window.js",
          "core/window/managed_window.xml": "tutorials/hibou_os/8/managed_window.xml",
          "core/window/window_manager.js": "tutorials/hibou_os/6/window_manager.js",
          "core/window/window_manager.xml": "tutorials/hibou_os/6/window_manager.xml",
          "apps/clock/index.js": "tutorials/hibou_os/7/clock_index.js",
          "apps/clock/clock_app.js": "tutorials/hibou_os/5/clock_app.js",
          "apps/clock/clock_app.xml": "tutorials/hibou_os/5/clock_app.xml",
          "apps/clock/clock_systray.js": "tutorials/hibou_os/2/clock.js",
          "apps/clock/clock_systray.xml": "tutorials/hibou_os/2/clock.xml",
          "apps/notepad/index.js": "tutorials/hibou_os/7/notepad_index.js",
          "apps/notepad/notepad_app.js": "tutorials/hibou_os/7/notepad_app.js",
          "apps/notepad/notepad_app.css": "tutorials/hibou_os/7/notepad_app.css",
          "apps/calculator/index.js": "tutorials/hibou_os/7/calculator_index.js",
          "apps/calculator/calculator_app.js": "tutorials/hibou_os/7/calculator_app.js",
          "apps/calculator/calculator_app.css": "tutorials/hibou_os/7/calculator_app.css",
        },
        solution: {
          "core/window/window.js": "tutorials/hibou_os/9/window.js",
          "core/window/window.xml": "tutorials/hibou_os/9/window.xml",
          "core/window/window_manager.js": "tutorials/hibou_os/9/window_manager.js",
          "core/window/window_manager.xml": "tutorials/hibou_os/9/window_manager.xml",
          "core/window/managed_window.js": null,
          "core/window/managed_window.xml": null,
        },
      },
      {
        title: "Dragging windows",
        files: {
          "readme.md": "tutorials/hibou_os/10/readme.md",
          "main.js": "tutorials/hibou_os/7/main_solution.js",
          "core/hibou.js": "tutorials/hibou_os/7/hibou_solution.js",
          "core/hibou.xml": "tutorials/hibou_os/7/hibou_solution.xml",
          "core/hibou.css": "tutorials/hibou_os/1/hibou_solution.css",
          "core/taskbar.js": "tutorials/hibou_os/7/taskbar_solution.js",
          "core/taskbar.xml": "tutorials/hibou_os/7/taskbar_solution.xml",
          "core/taskbar.css": "tutorials/hibou_os/2/taskbar_solution.css",
          "core/window/window.js": "tutorials/hibou_os/9/window.js",
          "core/window/window.xml": "tutorials/hibou_os/9/window.xml",
          "core/window/window.css": "tutorials/hibou_os/3/window.css",
          "core/window/window_manager_plugin.js": "tutorials/hibou_os/8/window_manager_plugin.js",
          "core/window/window_manager.js": "tutorials/hibou_os/9/window_manager.js",
          "core/window/window_manager.xml": "tutorials/hibou_os/9/window_manager.xml",
          "apps/clock/index.js": "tutorials/hibou_os/7/clock_index.js",
          "apps/clock/clock_app.js": "tutorials/hibou_os/5/clock_app.js",
          "apps/clock/clock_app.xml": "tutorials/hibou_os/5/clock_app.xml",
          "apps/clock/clock_systray.js": "tutorials/hibou_os/2/clock.js",
          "apps/clock/clock_systray.xml": "tutorials/hibou_os/2/clock.xml",
          "apps/notepad/index.js": "tutorials/hibou_os/7/notepad_index.js",
          "apps/notepad/notepad_app.js": "tutorials/hibou_os/7/notepad_app.js",
          "apps/notepad/notepad_app.css": "tutorials/hibou_os/7/notepad_app.css",
          "apps/calculator/index.js": "tutorials/hibou_os/7/calculator_index.js",
          "apps/calculator/calculator_app.js": "tutorials/hibou_os/7/calculator_app.js",
          "apps/calculator/calculator_app.css": "tutorials/hibou_os/7/calculator_app.css",
        },
        solution: {
          "core/window/window_manager_plugin.js": "tutorials/hibou_os/10/window_manager_plugin.js",
          "core/window/window.js": "tutorials/hibou_os/10/window.js",
          "core/window/window.xml": "tutorials/hibou_os/10/window.xml",
        },
      },
      {
        title: "Reusable drag and drop",
        files: {
          "readme.md": "tutorials/hibou_os/11/readme.md",
          "main.js": "tutorials/hibou_os/7/main_solution.js",
          "core/hibou.js": "tutorials/hibou_os/7/hibou_solution.js",
          "core/hibou.xml": "tutorials/hibou_os/7/hibou_solution.xml",
          "core/hibou.css": "tutorials/hibou_os/1/hibou_solution.css",
          "core/taskbar.js": "tutorials/hibou_os/7/taskbar_solution.js",
          "core/taskbar.xml": "tutorials/hibou_os/7/taskbar_solution.xml",
          "core/taskbar.css": "tutorials/hibou_os/2/taskbar_solution.css",
          "core/window/window.js": "tutorials/hibou_os/10/window.js",
          "core/window/window.xml": "tutorials/hibou_os/10/window.xml",
          "core/window/window.css": "tutorials/hibou_os/3/window.css",
          "core/window/window_manager_plugin.js": "tutorials/hibou_os/10/window_manager_plugin.js",
          "core/window/window_manager.js": "tutorials/hibou_os/9/window_manager.js",
          "core/window/window_manager.xml": "tutorials/hibou_os/9/window_manager.xml",
          "apps/clock/index.js": "tutorials/hibou_os/7/clock_index.js",
          "apps/clock/clock_app.js": "tutorials/hibou_os/5/clock_app.js",
          "apps/clock/clock_app.xml": "tutorials/hibou_os/5/clock_app.xml",
          "apps/clock/clock_systray.js": "tutorials/hibou_os/2/clock.js",
          "apps/clock/clock_systray.xml": "tutorials/hibou_os/2/clock.xml",
          "apps/notepad/index.js": "tutorials/hibou_os/7/notepad_index.js",
          "apps/notepad/notepad_app.js": "tutorials/hibou_os/7/notepad_app.js",
          "apps/notepad/notepad_app.css": "tutorials/hibou_os/7/notepad_app.css",
          "apps/calculator/index.js": "tutorials/hibou_os/7/calculator_index.js",
          "apps/calculator/calculator_app.js": "tutorials/hibou_os/7/calculator_app.js",
          "apps/calculator/calculator_app.css": "tutorials/hibou_os/7/calculator_app.css",
        },
        solution: {
          "core/window/window.js": "tutorials/hibou_os/11/window.js",
          "core/window/window.xml": "tutorials/hibou_os/11/window.xml",
          "core/utils/drag_and_drop.js": "tutorials/hibou_os/11/drag_and_drop.js",
        },
      },
      {
        title: "App plugins and validation",
        files: {
          "readme.md": "tutorials/hibou_os/12/readme.md",
          "main.js": "tutorials/hibou_os/7/main_solution.js",
          "core/hibou.js": "tutorials/hibou_os/7/hibou_solution.js",
          "core/hibou.xml": "tutorials/hibou_os/7/hibou_solution.xml",
          "core/hibou.css": "tutorials/hibou_os/1/hibou_solution.css",
          "core/taskbar.js": "tutorials/hibou_os/7/taskbar_solution.js",
          "core/taskbar.xml": "tutorials/hibou_os/7/taskbar_solution.xml",
          "core/taskbar.css": "tutorials/hibou_os/2/taskbar_solution.css",
          "core/window/window.js": "tutorials/hibou_os/11/window.js",
          "core/window/window.xml": "tutorials/hibou_os/11/window.xml",
          "core/window/window.css": "tutorials/hibou_os/3/window.css",
          "core/window/window_manager_plugin.js": "tutorials/hibou_os/10/window_manager_plugin.js",
          "core/window/window_manager.js": "tutorials/hibou_os/9/window_manager.js",
          "core/window/window_manager.xml": "tutorials/hibou_os/9/window_manager.xml",
          "core/utils/drag_and_drop.js": "tutorials/hibou_os/11/drag_and_drop.js",
          "apps/clock/index.js": "tutorials/hibou_os/7/clock_index.js",
          "apps/clock/clock_app.js": "tutorials/hibou_os/5/clock_app.js",
          "apps/clock/clock_app.xml": "tutorials/hibou_os/5/clock_app.xml",
          "apps/clock/clock_systray.js": "tutorials/hibou_os/2/clock.js",
          "apps/clock/clock_systray.xml": "tutorials/hibou_os/2/clock.xml",
          "apps/notepad/index.js": "tutorials/hibou_os/7/notepad_index.js",
          "apps/notepad/notepad_app.js": "tutorials/hibou_os/7/notepad_app.js",
          "apps/notepad/notepad_app.css": "tutorials/hibou_os/7/notepad_app.css",
          "apps/calculator/index.js": "tutorials/hibou_os/7/calculator_index.js",
          "apps/calculator/calculator_app.js": "tutorials/hibou_os/7/calculator_app.js",
          "apps/calculator/calculator_app.css": "tutorials/hibou_os/7/calculator_app.css",
        },
        solution: {
          "core/hibou.js": "tutorials/hibou_os/12/hibou_solution.js",
          "apps/notepad/index.js": "tutorials/hibou_os/12/notepad_index.js",
          "apps/notepad/notepad_app.js": "tutorials/hibou_os/12/notepad_app.js",
          "apps/notepad/notepad_plugin.js": "tutorials/hibou_os/12/notepad_plugin.js",
        },
      },
      {
        title: "Registries: the key to extensibility",
        files: {
          "readme.md": "tutorials/hibou_os/13/readme.md",
          "main.js": "tutorials/hibou_os/7/main_solution.js",
          "core/hibou.js": "tutorials/hibou_os/12/hibou_solution.js",
          "core/hibou.xml": "tutorials/hibou_os/7/hibou_solution.xml",
          "core/hibou.css": "tutorials/hibou_os/1/hibou_solution.css",
          "core/taskbar.js": "tutorials/hibou_os/7/taskbar_solution.js",
          "core/taskbar.xml": "tutorials/hibou_os/7/taskbar_solution.xml",
          "core/taskbar.css": "tutorials/hibou_os/2/taskbar_solution.css",
          "core/window/window.js": "tutorials/hibou_os/11/window.js",
          "core/window/window.xml": "tutorials/hibou_os/11/window.xml",
          "core/window/window.css": "tutorials/hibou_os/3/window.css",
          "core/window/window_manager_plugin.js": "tutorials/hibou_os/10/window_manager_plugin.js",
          "core/window/window_manager.js": "tutorials/hibou_os/9/window_manager.js",
          "core/window/window_manager.xml": "tutorials/hibou_os/9/window_manager.xml",
          "core/utils/drag_and_drop.js": "tutorials/hibou_os/11/drag_and_drop.js",
          "apps/clock/index.js": "tutorials/hibou_os/7/clock_index.js",
          "apps/clock/clock_app.js": "tutorials/hibou_os/5/clock_app.js",
          "apps/clock/clock_app.xml": "tutorials/hibou_os/5/clock_app.xml",
          "apps/clock/clock_systray.js": "tutorials/hibou_os/2/clock.js",
          "apps/clock/clock_systray.xml": "tutorials/hibou_os/2/clock.xml",
          "apps/notepad/index.js": "tutorials/hibou_os/12/notepad_index.js",
          "apps/notepad/notepad_app.js": "tutorials/hibou_os/12/notepad_app.js",
          "apps/notepad/notepad_app.css": "tutorials/hibou_os/7/notepad_app.css",
          "apps/notepad/notepad_plugin.js": "tutorials/hibou_os/12/notepad_plugin.js",
          "apps/calculator/index.js": "tutorials/hibou_os/7/calculator_index.js",
          "apps/calculator/calculator_app.js": "tutorials/hibou_os/7/calculator_app.js",
          "apps/calculator/calculator_app.css": "tutorials/hibou_os/7/calculator_app.css",
        },
        solution: {
          "main.js": "tutorials/hibou_os/13/main_solution.js",
          "core/hibou.js": "tutorials/hibou_os/13/hibou_solution.js",
          "core/hibou.xml": "tutorials/hibou_os/13/hibou_solution.xml",
          "core/taskbar.js": "tutorials/hibou_os/13/taskbar_solution.js",
          "core/taskbar.xml": "tutorials/hibou_os/13/taskbar_solution.xml",
          "core/registries.js": "tutorials/hibou_os/13/registries.js",
          "apps/clock/index.js": "tutorials/hibou_os/13/clock_index.js",
          "apps/notepad/index.js": "tutorials/hibou_os/13/notepad_index.js",
          "apps/calculator/index.js": "tutorials/hibou_os/13/calculator_index.js",
        },
      },
      {
        title: "A browser app",
        files: {
          "readme.md": "tutorials/hibou_os/14/readme.md",
          "main.js": "tutorials/hibou_os/13/main_solution.js",
          "core/hibou.js": "tutorials/hibou_os/13/hibou_solution.js",
          "core/hibou.xml": "tutorials/hibou_os/13/hibou_solution.xml",
          "core/hibou.css": "tutorials/hibou_os/1/hibou_solution.css",
          "core/registries.js": "tutorials/hibou_os/13/registries.js",
          "core/taskbar.js": "tutorials/hibou_os/13/taskbar_solution.js",
          "core/taskbar.xml": "tutorials/hibou_os/13/taskbar_solution.xml",
          "core/taskbar.css": "tutorials/hibou_os/2/taskbar_solution.css",
          "core/window/window.js": "tutorials/hibou_os/11/window.js",
          "core/window/window.xml": "tutorials/hibou_os/11/window.xml",
          "core/window/window.css": "tutorials/hibou_os/3/window.css",
          "core/window/window_manager_plugin.js": "tutorials/hibou_os/10/window_manager_plugin.js",
          "core/window/window_manager.js": "tutorials/hibou_os/9/window_manager.js",
          "core/window/window_manager.xml": "tutorials/hibou_os/9/window_manager.xml",
          "core/utils/drag_and_drop.js": "tutorials/hibou_os/11/drag_and_drop.js",
          "apps/clock/index.js": "tutorials/hibou_os/13/clock_index.js",
          "apps/clock/clock_app.js": "tutorials/hibou_os/5/clock_app.js",
          "apps/clock/clock_app.xml": "tutorials/hibou_os/5/clock_app.xml",
          "apps/clock/clock_systray.js": "tutorials/hibou_os/2/clock.js",
          "apps/clock/clock_systray.xml": "tutorials/hibou_os/2/clock.xml",
          "apps/notepad/index.js": "tutorials/hibou_os/13/notepad_index.js",
          "apps/notepad/notepad_app.js": "tutorials/hibou_os/12/notepad_app.js",
          "apps/notepad/notepad_app.css": "tutorials/hibou_os/7/notepad_app.css",
          "apps/notepad/notepad_plugin.js": "tutorials/hibou_os/12/notepad_plugin.js",
          "apps/calculator/index.js": "tutorials/hibou_os/13/calculator_index.js",
          "apps/calculator/calculator_app.js": "tutorials/hibou_os/7/calculator_app.js",
          "apps/calculator/calculator_app.css": "tutorials/hibou_os/7/calculator_app.css",
        },
        solution: {
          "main.js": "tutorials/hibou_os/14/main_solution.js",
          "core/registries.js": "tutorials/hibou_os/14/registries.js",
          "core/window/window_manager_plugin.js": "tutorials/hibou_os/14/window_manager_plugin.js",
          "core/window/window.js": "tutorials/hibou_os/14/window.js",
          "core/window/window_manager.xml": "tutorials/hibou_os/14/window_manager.xml",
          "core/taskbar.xml": "tutorials/hibou_os/14/taskbar_solution.xml",
          "apps/browser/index.js": "tutorials/hibou_os/14/browser_index.js",
          "apps/browser/browser_app.js": "tutorials/hibou_os/14/browser_app.js",
          "apps/browser/browser_app.css": "tutorials/hibou_os/14/browser_app.css",
        },
      },
      {
        title: "Multiple workspaces",
        files: {
          "readme.md": "tutorials/hibou_os/15/readme.md",
          "main.js": "tutorials/hibou_os/14/main_solution.js",
          "core/hibou.js": "tutorials/hibou_os/13/hibou_solution.js",
          "core/hibou.xml": "tutorials/hibou_os/13/hibou_solution.xml",
          "core/hibou.css": "tutorials/hibou_os/1/hibou_solution.css",
          "core/registries.js": "tutorials/hibou_os/14/registries.js",
          "core/taskbar.js": "tutorials/hibou_os/13/taskbar_solution.js",
          "core/taskbar.xml": "tutorials/hibou_os/14/taskbar_solution.xml",
          "core/taskbar.css": "tutorials/hibou_os/2/taskbar_solution.css",
          "core/window/window.js": "tutorials/hibou_os/14/window.js",
          "core/window/window.xml": "tutorials/hibou_os/11/window.xml",
          "core/window/window.css": "tutorials/hibou_os/3/window.css",
          "core/window/window_manager_plugin.js": "tutorials/hibou_os/14/window_manager_plugin.js",
          "core/window/window_manager.js": "tutorials/hibou_os/9/window_manager.js",
          "core/window/window_manager.xml": "tutorials/hibou_os/14/window_manager.xml",
          "core/utils/drag_and_drop.js": "tutorials/hibou_os/11/drag_and_drop.js",
          "apps/clock/index.js": "tutorials/hibou_os/13/clock_index.js",
          "apps/clock/clock_app.js": "tutorials/hibou_os/5/clock_app.js",
          "apps/clock/clock_app.xml": "tutorials/hibou_os/5/clock_app.xml",
          "apps/clock/clock_systray.js": "tutorials/hibou_os/2/clock.js",
          "apps/clock/clock_systray.xml": "tutorials/hibou_os/2/clock.xml",
          "apps/notepad/index.js": "tutorials/hibou_os/13/notepad_index.js",
          "apps/notepad/notepad_app.js": "tutorials/hibou_os/12/notepad_app.js",
          "apps/notepad/notepad_app.css": "tutorials/hibou_os/7/notepad_app.css",
          "apps/notepad/notepad_plugin.js": "tutorials/hibou_os/12/notepad_plugin.js",
          "apps/calculator/index.js": "tutorials/hibou_os/13/calculator_index.js",
          "apps/calculator/calculator_app.js": "tutorials/hibou_os/7/calculator_app.js",
          "apps/calculator/calculator_app.css": "tutorials/hibou_os/7/calculator_app.css",
          "apps/browser/index.js": "tutorials/hibou_os/14/browser_index.js",
          "apps/browser/browser_app.js": "tutorials/hibou_os/14/browser_app.js",
          "apps/browser/browser_app.css": "tutorials/hibou_os/14/browser_app.css",
        },
        solution: {
          "core/taskbar.js": "tutorials/hibou_os/15/taskbar_solution.js",
          "core/taskbar.xml": "tutorials/hibou_os/15/taskbar_solution.xml",
          "core/workspace_switcher.js": "tutorials/hibou_os/15/workspace_switcher.js",
          "core/workspace_switcher.xml": "tutorials/hibou_os/15/workspace_switcher.xml",
          "core/workspace_switcher.css": "tutorials/hibou_os/15/workspace_switcher.css",
          "core/window/window_manager_plugin.js": "tutorials/hibou_os/15/window_manager_plugin.js",
          "core/window/window_manager.js": "tutorials/hibou_os/15/window_manager.js",
          "core/window/window_manager.xml": "tutorials/hibou_os/15/window_manager.xml",
          "core/window/window_manager.css": "tutorials/hibou_os/15/window_manager.css",
        },
      },
    ],
  },
];

const EXAMPLES = {
  v4: EXAMPLES_V4.map((example) => ({
    ...example,
    files: withVersion("v3", example.files)
  })),
  v2: EXAMPLES_V2.map((example) => ({
    ...example,
    files: withVersion("v2", example.files)
  }))
};

const TUTORIALS = {
  v4: TUTORIALS_V4.map((item) => ({
    ...item,
    steps: item.steps.map((step) => ({
      ...step,
      files: withVersion("v3", step.files),
      solution: withVersion("v3", step.solution)
    }))
  })),
};

const WELCOME_STATE_V4 = {
  pills: [
    'Class Component',
    'Signal-based Reactivity',
    'Hooks',
    'Shared instances'
  ],
  version: "Owl 4 prototype",
};

const WELCOME_STATE_V2 = {
  pills: [
    'Class Component',
    'State-based Reactivity',
    'Hooks',
    'Slots'
  ],
  version: "v2.8.3",
};

const WELCOME_STATE = {
  v4: WELCOME_STATE_V4,
  v2: WELCOME_STATE_V2
};

const fileCache = {};
const loadFile = (path) => {
  if (!(path in fileCache)) {
    fileCache[path] = fetch(path).then((result) => {
      if (!result.ok) {
        throw new Error("Error while fetching xml templates");
      }
      return result.text();
    });
  }
  return fileCache[path];
};

async function loadFilesFromMapping(fileMapping) {
  const entries = await Promise.all(
    Object.entries(fileMapping).map(async ([playgroundName, actualPath]) => {
      if (actualPath === null) {
        return [playgroundName, null];
      }
      try {
        const content = await loadFile(`./samples/${actualPath}`);
        return [playgroundName, content];
      } catch {
        return null;
      }
    })
  );
  return Object.fromEntries(entries.filter(Boolean));
}

export { helloWorld, WELCOME_STATE, EXAMPLES, TUTORIALS, fileCache, loadFile, loadFilesFromMapping };
