import {
  __info__,
  Component,
  computed,
  mount,
  onWillDestroy,
  Loading,
  usePlugin,
  providePlugins,
  signal,
  useEffect,
} from "@odoo/owl";
import {
  CodeEditor,
  ContentView,
  Explorer,
  ProjectManager,
  SettingsDialog,
  ConfirmDialog,
  TutorialBar,
} from "./components.js";
import {
  CodePlugin,
  DialogPlugin,
  LocalStoragePlugin,
  ProjectPlugin,
  SettingsPlugin,
  TemplatePlugin,
  VersionPlugin,
  ViewPlugin,
} from "./plugins.js";
import { HELLO_WORLD_JS, loadFile } from "./samples.js";
import * as monaco from "@libs/monaco";
import { initiateMonaco } from "./monaco/initialize_monaco.js";
import { debounce, loadJS } from "./utils.js";

class Playground extends Component {
  static template = "Playground";
  static components = { Loading, CodeEditor, ContentView, Explorer, ProjectManager, TutorialBar };

  setup() {
    this.version = __info__.version;
    providePlugins([
      CodePlugin,
      VersionPlugin,
      TemplatePlugin,
      ProjectPlugin,
      LocalStoragePlugin,
      SettingsPlugin,
      DialogPlugin,
      ViewPlugin,
    ]);

    this.code = usePlugin(CodePlugin);
    this.owlVersion = usePlugin(VersionPlugin);
    this.project = usePlugin(ProjectPlugin);
    this.templatePlugin = usePlugin(TemplatePlugin);
    this.localStorage = usePlugin(LocalStoragePlugin);
    this.settings = usePlugin(SettingsPlugin);
    this.dialog = usePlugin(DialogPlugin);
    this.view = usePlugin(ViewPlugin);

    this.templates = this.templatePlugin.list();
    this.categories = this.templatePlugin.categories();
    this.tutorials = computed(() => this.templatePlugin.list().filter((t) => t.isTutorial));
    this.nonTutorialCategories = computed(() =>
      this.templatePlugin.categories()
        .filter((cat) => cat.name !== "Tutorials")
        .map((cat) => ({
          ...cat,
          templates: cat.templates.filter((t) => !t.isTutorial),
        }))
    );
    this.copied = signal(null);
    this.templateSelectRef = signal.ref();

    this.currentTemplateValue = computed(() => {
      const project = this.project.activeProject();
      if (!project || !project.templateDesc) return "";
      if (this.project.isCurrentProjectDirty()) return "";
      const val = project.tutorial ? `tutorial:${project.templateDesc}` : project.templateDesc;
      return `${project.version}:${val}`;
    });

    this.currentOWLVersion = computed(() => {
      const project = this.project.activeProject();
      if (!project || !project.version || this.project.isCurrentProjectDirty()) return this.owlVersion.version();
      return project.version;
    });

    useEffect(() => {
      const el = this.templateSelectRef();
      const val = this.currentTemplateValue();
      if (el) el.value = val;
    });

    useEffect(() => {
      const val = this.currentOWLVersion();
      this.owlVersion.switchVersion(val);
    })

    this.hashData = null;
    this.hashTutorial = null;
    if (window.location.hash) {
      const hash = decodeURIComponent(window.location.hash.slice(1));
      const tutorial = this.templatePlugin.tutorials().find((t) => t.id === hash);
      if (tutorial) {
        this.hashTutorial = tutorial;
      } else {
        try {
          const decodedHash = decodeURIComponent(atob(hash));
          const parsed = JSON.parse(decodedHash);
          if ("js" in parsed && typeof parsed.js === "string") {
            const { js, css, xml } = parsed;
            const fileNames = [];
            const contents = {};
            if (js) {
              fileNames.push("main.js");
              contents["main.js"] = js;
            }
            if (xml && xml !== "<templates>\n</templates>") {
              fileNames.push("main.xml");
              contents["main.xml"] = xml;
            }
            if (css) {
              fileNames.push("main.css");
              contents["main.css"] = css;
            }
            if (fileNames.length === 0) {
              fileNames.push("main.js");
              contents["main.js"] = "";
            }
            this.hashData = { fileNames, contents };
          } else {
            this.hashData = { fileNames: Object.keys(parsed), contents: parsed };
          }
        } catch {}
      }
    }

    const initialProject = this.initializeProject();
    this.ready = computed(() => initialProject);

    this.hashHandled = false;
    useEffect(() => {
      const project = this.project.activeProject();
      if (!project) return;
      if (project.tutorial && project.tutorialId) {
        history.replaceState(null, "", "#" + project.tutorialId);
      } else if (this.hashHandled) {
        if (window.location.hash) {
          history.replaceState(null, "", window.location.pathname + window.location.search);
        }
      }
      this.hashHandled = true;
    });

    this.exportStandaloneApp = debounce(this.exportStandaloneApp, 250, true);

    const onKeyDown = (ev) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key === "Enter") {
        ev.preventDefault();
        this.code.run();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    onWillDestroy(() => document.removeEventListener("keydown", onKeyDown));
  }

  async initializeProject() {
    if (this.hashTutorial) {
      await this.openTutorial(this.hashTutorial);
    } else if (this.hashData) {
      const { fileNames, contents } = this.hashData;
      this.project.createProject("shared_code", fileNames, contents);
    } else {
      this.project.createProject(
        "hello_world",
        ["main.js"],
        {
          "main.js": HELLO_WORLD_JS,
        },
        "Hello World"
      );
    }

    const searchParams = new URLSearchParams(window.location.search);
    const version = searchParams.get('v');
    if(version){
      this.owlVersion.switchVersion(version);
    }
    return true;
  }

  onVersionChange(ev){
    ev.preventDefault();
    const ver = ev.target.value;
    this.dialog.showDialog(ConfirmDialog, {
      message: `Warning: Your code may not be compatible with Owl ${ver}. Switching versions could break your app.`,
      confirmLabel: "Switch Anyway",
      onConfirm: () => {
        const templateSelect = this.templateSelectRef();
        if(templateSelect) templateSelect.value = '';
        this.owlVersion.switchVersion(ver);
      }
    });
  }

  async onTemplateChange(ev) {
    const owlVersion = this.owlVersion.version();
    const desc = ev.target.value.slice(owlVersion.length + 1);
    ev.target.blur();
    if (!desc) return;

    if (desc.startsWith("tutorial:")) {
      const tutorialDesc = desc.slice(9);
      const tutorial = this.tutorials().find((t) => t.description === tutorialDesc);
      if (tutorial) {
        await this.openTutorial(tutorial);
        this.code.requestFocus();
      }
      return;
    }

    const template = this.templatePlugin.list().find((t) => t.description === desc);
    if (!template) return;

    const projects = this.project.projects();
    const activeProject = this.project.activeProject();
    if (projects.length === 1 && activeProject && !this.project.isProjectDirty(activeProject)) {
      this.project.deleteProject(activeProject.id, true);
    }

    const contents = await template.code();
    const fileNames = Object.keys(contents);
    const projectId = template.id || desc.toLowerCase().replace(/[^a-z0-9]+/g, "_");
    this.project.createProject(projectId, fileNames, contents, desc);
    this.view.setShowProjectManager(false);
    this.code.requestFocus();
  }

  async openTutorial(tutorial) {
    await this.templatePlugin.openTutorial(tutorial);
    this.view.setShowProjectManager(false);
  }

  shareCode() {
    const snapshot = this.code.getSnapshot();
    const encodedSnapshot = encodeURIComponent(JSON.stringify(snapshot));
    const state = btoa(encodedSnapshot);
    const link = new URL(window.location.href);
    link.hash = state;
    link.searchParams.set('v', this.owlVersion.version());
    if (navigator.clipboard) {
      navigator.clipboard.writeText(link.href);
      clearTimeout(this.copied());
      this.copied.set(setTimeout(() => this.copied.set(null), 2000));
    }
    window.location.href = link.href;
  }

  onMouseDown() {
    const resizer = (ev) => this.settings.setLeftPaneWidth(ev.clientX);

    document.body.addEventListener("mousemove", resizer);
    for (const iframe of document.getElementsByTagName("iframe")) {
      iframe.classList.add("disabled");
    }

    document.body.addEventListener(
      "mouseup",
      () => {
        document.body.removeEventListener("mousemove", resizer);
        for (const iframe of document.getElementsByTagName("iframe")) {
          iframe.classList.remove("disabled");
        }
      },
      { once: true }
    );
  }

  onSidebarMouseDown() {
    const resizer = (ev) => this.settings.setSidebarWidth(ev.clientX);

    document.body.addEventListener("mousemove", resizer);
    for (const iframe of document.getElementsByTagName("iframe")) {
      iframe.classList.add("disabled");
    }

    document.body.addEventListener(
      "mouseup",
      () => {
        document.body.removeEventListener("mousemove", resizer);
        for (const iframe of document.getElementsByTagName("iframe")) {
          iframe.classList.remove("disabled");
        }
      },
      { once: true }
    );
  }

  openSettings() {
    this.dialog.showDialog(SettingsDialog);
  }

  onDialogKeydown(ev) {
    if (ev.key !== "Tab") return;
    const overlay = ev.currentTarget;
    const focusable = overlay.querySelectorAll(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    );
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (ev.shiftKey && document.activeElement === first) {
      ev.preventDefault();
      last.focus();
    } else if (!ev.shiftKey && document.activeElement === last) {
      ev.preventDefault();
      first.focus();
    }
  }

  async exportStandaloneApp() {
    const snapshot = this.code.getSnapshot();
    await loadJS("libs/jszip.min.js");
    const zip = new JSZip();
    for (const [fileName, content] of Object.entries(snapshot)) {
      zip.file(fileName, content);
    }
    await loadJS("libs/FileSaver.min.js");
    const project = this.project.activeProject();
    const zipName = (project ? project.name : "app").replace(/[^a-zA-Z0-9_-]/g, "_") + ".zip";
    saveAs(await zip.generateAsync({ type: "blob" }), zipName);
  }
}

async function start() {
  document.title = `${document.title} (v${__info__.version})`;
  const commit = `https://github.com/odoo/owl/commit/${__info__.hash}`;
  console.info(`This application is using Owl built with the following commit:`, commit);
  const [templates] = await Promise.all([loadFile("templates.xml"), initiateMonaco(monaco)]);
  await mount(Playground, document.body, {
    name: "Owl Playground",
    templates,
  });
}

start();
