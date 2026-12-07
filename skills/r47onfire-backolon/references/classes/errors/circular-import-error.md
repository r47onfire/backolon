# Classes

## errors

### `CircularImportError`
The module tried to (directly or indirectly) import itself.
*extends `ImportError`*
```ts
constructor(message?: keyof BackolonErrorArgs, offense: [name: string] | [name: string] | [name: string] | [target: any] | [target: any] | [value: any] | [op: string, left: any, right: any] | [left: any, right: any] | [op: string, obj: any] | [op: string, left: any, right: any] | [left: any, right: any] | [obj: any] | [obj: any, parents: any[]] | [name: Identifier] | [name: Identifier] | [name: Identifier] | [] | [name: Identifier] | [obj: any] | [obj: any] | [obj: any] | [obj: any] | [guard: any] | [error: any] | [form: CSTNode<any>] | [node: CSTNode<any>] | [node: CSTNode<any>] | [obj: any] | [obj: any] | [obj: any, bad: any] | [obj: any, bad: any] | [node: CSTNode<any>] | [obj: any] | [e: any] | [esc: any] | [culprits: Module[]] | [url: URL] | [url: URL], traceback: LinkedList<StackTreeNode>, children: BaseBackolonError<keyof BackolonErrorArgs>[], options: ErrorOptions): CircularImportError
```
**Properties:**
- `offense: [name: string] | [name: string] | [name: string] | [target: any] | [target: any] | [value: any] | [op: string, left: any, right: any] | [left: any, right: any] | [op: string, obj: any] | [op: string, left: any, right: any] | [left: any, right: any] | [obj: any] | [obj: any, parents: any[]] | [name: Identifier] | [name: Identifier] | [name: Identifier] | [] | [name: Identifier] | [obj: any] | [obj: any] | [obj: any] | [obj: any] | [guard: any] | [error: any] | [form: CSTNode<any>] | [node: CSTNode<any>] | [node: CSTNode<any>] | [obj: any] | [obj: any] | [obj: any, bad: any] | [obj: any, bad: any] | [node: CSTNode<any>] | [obj: any] | [e: any] | [esc: any] | [culprits: Module[]] | [url: URL] | [url: URL]`
- `traceback: LinkedList<StackTreeNode>`
- `children: BaseBackolonError<keyof BackolonErrorArgs>[]`
**Methods:**
- `toString(): string` — Returns a string representation of an object.
