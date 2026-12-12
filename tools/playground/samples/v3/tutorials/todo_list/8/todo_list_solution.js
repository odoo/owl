import { signal, provide, use } from "@odoo/owl";
import { TodoItem } from "./todo_item";
import { TodoListPlugin } from "./todo_list_plugin";
import { useAutofocus } from "./utils";

export class TodoList {
    static template = "tutorial.TodoList";
    static components = { TodoItem };

    input = signal.ref();

    setup() {
        provide([TodoListPlugin]);
        this.todoList = use(TodoListPlugin);
        useAutofocus(this.input);
    }

    addTodo(ev) {
        if (ev.type === "click" || ev.key === "Enter") {
            const input = ev.type === "click" ? ev.target.previousElementSibling : ev.target;
            this.todoList.addTodo(input.value);
            input.value = "";
        }
    }
}
