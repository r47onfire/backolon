# Classes

## errors

### `BaseBackolonError`
Generic base class for an error thrown by a Backolon program.
*extends `Error`*
```ts
constructor<T>(message: T, offense: BackolonErrorArgs[T], traceback: LinkedList<StackTreeNode>, children: BaseBackolonError<keyof BackolonErrorArgs>[], options: ErrorOptions): BaseBackolonError<T>
```
**Properties:**
- `offense: BackolonErrorArgs[T]`
- `traceback: LinkedList<StackTreeNode>`
- `children: BaseBackolonError<keyof BackolonErrorArgs>[]`
**Methods:**
- `toString(): string` — Returns a string representation of an object.

### `RuntimeError`
Something very unexpected went wrong.
*extends `BaseBackolonError`*
```ts
constructor(message: keyof BackolonErrorArgs, offense: [name: string] | [name: string] | [name: string] | [target: any] | [target: any] | [value: any] | [op: string, left: any, right: any] | [left: any, right: any] | [op: string, obj: any] | [op: string, left: any, right: any] | [left: any, right: any] | [obj: any] | [obj: any, parents: any[]] | [name: Identifier] | [name: Identifier] | [name: Identifier] | [] | [name: Identifier] | [obj: any] | [obj: any] | [obj: any] | [obj: any] | [guard: any] | [form: CSTNode<any>] | [node: CSTNode<any>] | [node: CSTNode<any>] | [obj: any] | [obj: any] | [obj: any, bad: any] | [obj: any, bad: any] | [esc: any] | [culprits: Module[]] | [url: URL] | [url: URL], traceback: LinkedList<StackTreeNode>, children: BaseBackolonError<keyof BackolonErrorArgs>[], options: ErrorOptions): RuntimeError
```
*Inherits 3 properties from `BaseBackolonError` — see [`BaseBackolonError`](../basebackolonerror.md)*
**Methods:**
- `toString(): string` — Returns a string representation of an object.

### `KeyboardInterrupt`
The user pressed the stop button.
*extends `BaseBackolonError`*
```ts
constructor(message: keyof BackolonErrorArgs, offense: [name: string] | [name: string] | [name: string] | [target: any] | [target: any] | [value: any] | [op: string, left: any, right: any] | [left: any, right: any] | [op: string, obj: any] | [op: string, left: any, right: any] | [left: any, right: any] | [obj: any] | [obj: any, parents: any[]] | [name: Identifier] | [name: Identifier] | [name: Identifier] | [] | [name: Identifier] | [obj: any] | [obj: any] | [obj: any] | [obj: any] | [guard: any] | [form: CSTNode<any>] | [node: CSTNode<any>] | [node: CSTNode<any>] | [obj: any] | [obj: any] | [obj: any, bad: any] | [obj: any, bad: any] | [esc: any] | [culprits: Module[]] | [url: URL] | [url: URL], traceback: LinkedList<StackTreeNode>, children: BaseBackolonError<keyof BackolonErrorArgs>[], options: ErrorOptions): KeyboardInterrupt
```
*Inherits 3 properties from `BaseBackolonError` — see [`BaseBackolonError`](../basebackolonerror.md)*
**Methods:**
- `toString(): string` — Returns a string representation of an object.

### `BackolonError`
Base for all normal errors.
*extends `BaseBackolonError`*
```ts
constructor(message: keyof BackolonErrorArgs, offense: [name: string] | [name: string] | [name: string] | [target: any] | [target: any] | [value: any] | [op: string, left: any, right: any] | [left: any, right: any] | [op: string, obj: any] | [op: string, left: any, right: any] | [left: any, right: any] | [obj: any] | [obj: any, parents: any[]] | [name: Identifier] | [name: Identifier] | [name: Identifier] | [] | [name: Identifier] | [obj: any] | [obj: any] | [obj: any] | [obj: any] | [guard: any] | [form: CSTNode<any>] | [node: CSTNode<any>] | [node: CSTNode<any>] | [obj: any] | [obj: any] | [obj: any, bad: any] | [obj: any, bad: any] | [esc: any] | [culprits: Module[]] | [url: URL] | [url: URL], traceback: LinkedList<StackTreeNode>, children: BaseBackolonError<keyof BackolonErrorArgs>[], options: ErrorOptions): BackolonError
```
*Inherits 3 properties from `BaseBackolonError` — see [`BaseBackolonError`](../basebackolonerror.md)*
**Methods:**
- `toString(): string` — Returns a string representation of an object.

### `BTypeError`
Wrong type of value (e.g. expected a number, got string).
*extends `BackolonError`*
```ts
constructor(message: keyof BackolonErrorArgs, offense: [name: string] | [name: string] | [name: string] | [target: any] | [target: any] | [value: any] | [op: string, left: any, right: any] | [left: any, right: any] | [op: string, obj: any] | [op: string, left: any, right: any] | [left: any, right: any] | [obj: any] | [obj: any, parents: any[]] | [name: Identifier] | [name: Identifier] | [name: Identifier] | [] | [name: Identifier] | [obj: any] | [obj: any] | [obj: any] | [obj: any] | [guard: any] | [form: CSTNode<any>] | [node: CSTNode<any>] | [node: CSTNode<any>] | [obj: any] | [obj: any] | [obj: any, bad: any] | [obj: any, bad: any] | [esc: any] | [culprits: Module[]] | [url: URL] | [url: URL], traceback: LinkedList<StackTreeNode>, children: BaseBackolonError<keyof BackolonErrorArgs>[], options: ErrorOptions): BTypeError
```
*Inherits 3 properties from `BackolonError` — see [`BackolonError`](../backolonerror.md)*
**Methods:**
- `toString(): string` — Returns a string representation of an object.

### `BValueError`
Correct type, but invalid in some other way (e.g. repeating a sequence a
non-integer number of times).
*extends `BackolonError`*
```ts
constructor(message: keyof BackolonErrorArgs, offense: [name: string] | [name: string] | [name: string] | [target: any] | [target: any] | [value: any] | [op: string, left: any, right: any] | [left: any, right: any] | [op: string, obj: any] | [op: string, left: any, right: any] | [left: any, right: any] | [obj: any] | [obj: any, parents: any[]] | [name: Identifier] | [name: Identifier] | [name: Identifier] | [] | [name: Identifier] | [obj: any] | [obj: any] | [obj: any] | [obj: any] | [guard: any] | [form: CSTNode<any>] | [node: CSTNode<any>] | [node: CSTNode<any>] | [obj: any] | [obj: any] | [obj: any, bad: any] | [obj: any, bad: any] | [esc: any] | [culprits: Module[]] | [url: URL] | [url: URL], traceback: LinkedList<StackTreeNode>, children: BaseBackolonError<keyof BackolonErrorArgs>[], options: ErrorOptions): BValueError
```
*Inherits 3 properties from `BackolonError` — see [`BackolonError`](../backolonerror.md)*
**Methods:**
- `toString(): string` — Returns a string representation of an object.

### `BNameError`
Variable not found.
*extends `BackolonError`*
```ts
constructor(message: keyof BackolonErrorArgs, offense: [name: string] | [name: string] | [name: string] | [target: any] | [target: any] | [value: any] | [op: string, left: any, right: any] | [left: any, right: any] | [op: string, obj: any] | [op: string, left: any, right: any] | [left: any, right: any] | [obj: any] | [obj: any, parents: any[]] | [name: Identifier] | [name: Identifier] | [name: Identifier] | [] | [name: Identifier] | [obj: any] | [obj: any] | [obj: any] | [obj: any] | [guard: any] | [form: CSTNode<any>] | [node: CSTNode<any>] | [node: CSTNode<any>] | [obj: any] | [obj: any] | [obj: any, bad: any] | [obj: any, bad: any] | [esc: any] | [culprits: Module[]] | [url: URL] | [url: URL], traceback: LinkedList<StackTreeNode>, children: BaseBackolonError<keyof BackolonErrorArgs>[], options: ErrorOptions): BNameError
```
*Inherits 3 properties from `BackolonError` — see [`BackolonError`](../backolonerror.md)*
**Methods:**
- `toString(): string` — Returns a string representation of an object.

### `BSyntaxError`
Unparseable syntax or bad usage.
*extends `BackolonError`*
```ts
constructor(message: keyof BackolonErrorArgs, offense: [name: string] | [name: string] | [name: string] | [target: any] | [target: any] | [value: any] | [op: string, left: any, right: any] | [left: any, right: any] | [op: string, obj: any] | [op: string, left: any, right: any] | [left: any, right: any] | [obj: any] | [obj: any, parents: any[]] | [name: Identifier] | [name: Identifier] | [name: Identifier] | [] | [name: Identifier] | [obj: any] | [obj: any] | [obj: any] | [obj: any] | [guard: any] | [form: CSTNode<any>] | [node: CSTNode<any>] | [node: CSTNode<any>] | [obj: any] | [obj: any] | [obj: any, bad: any] | [obj: any, bad: any] | [esc: any] | [culprits: Module[]] | [url: URL] | [url: URL], traceback: LinkedList<StackTreeNode>, children: BaseBackolonError<keyof BackolonErrorArgs>[], options: ErrorOptions): BSyntaxError
```
*Inherits 3 properties from `BackolonError` — see [`BackolonError`](../backolonerror.md)*
**Methods:**
- `toString(): string` — Returns a string representation of an object.

### `NotImplementedError`
Function is not implemented.
*extends `BackolonError`*
```ts
constructor(message: keyof BackolonErrorArgs, offense: [name: string] | [name: string] | [name: string] | [target: any] | [target: any] | [value: any] | [op: string, left: any, right: any] | [left: any, right: any] | [op: string, obj: any] | [op: string, left: any, right: any] | [left: any, right: any] | [obj: any] | [obj: any, parents: any[]] | [name: Identifier] | [name: Identifier] | [name: Identifier] | [] | [name: Identifier] | [obj: any] | [obj: any] | [obj: any] | [obj: any] | [guard: any] | [form: CSTNode<any>] | [node: CSTNode<any>] | [node: CSTNode<any>] | [obj: any] | [obj: any] | [obj: any, bad: any] | [obj: any, bad: any] | [esc: any] | [culprits: Module[]] | [url: URL] | [url: URL], traceback: LinkedList<StackTreeNode>, children: BaseBackolonError<keyof BackolonErrorArgs>[], options: ErrorOptions): NotImplementedError
```
*Inherits 3 properties from `BackolonError` — see [`BackolonError`](../backolonerror.md)*
**Methods:**
- `toString(): string` — Returns a string representation of an object.

### `ImportError`
Base class for errors that occur when importing a module.
*extends `BackolonError`*
```ts
constructor(message: keyof BackolonErrorArgs, offense: [name: string] | [name: string] | [name: string] | [target: any] | [target: any] | [value: any] | [op: string, left: any, right: any] | [left: any, right: any] | [op: string, obj: any] | [op: string, left: any, right: any] | [left: any, right: any] | [obj: any] | [obj: any, parents: any[]] | [name: Identifier] | [name: Identifier] | [name: Identifier] | [] | [name: Identifier] | [obj: any] | [obj: any] | [obj: any] | [obj: any] | [guard: any] | [form: CSTNode<any>] | [node: CSTNode<any>] | [node: CSTNode<any>] | [obj: any] | [obj: any] | [obj: any, bad: any] | [obj: any, bad: any] | [esc: any] | [culprits: Module[]] | [url: URL] | [url: URL], traceback: LinkedList<StackTreeNode>, children: BaseBackolonError<keyof BackolonErrorArgs>[], options: ErrorOptions): ImportError
```
*Inherits 3 properties from `BackolonError` — see [`BackolonError`](../backolonerror.md)*
**Methods:**
- `toString(): string` — Returns a string representation of an object.

### `ModuleNotFoundError`
The requested module doesn't exist.
*extends `ImportError`*
```ts
constructor(message: keyof BackolonErrorArgs, offense: [name: string] | [name: string] | [name: string] | [target: any] | [target: any] | [value: any] | [op: string, left: any, right: any] | [left: any, right: any] | [op: string, obj: any] | [op: string, left: any, right: any] | [left: any, right: any] | [obj: any] | [obj: any, parents: any[]] | [name: Identifier] | [name: Identifier] | [name: Identifier] | [] | [name: Identifier] | [obj: any] | [obj: any] | [obj: any] | [obj: any] | [guard: any] | [form: CSTNode<any>] | [node: CSTNode<any>] | [node: CSTNode<any>] | [obj: any] | [obj: any] | [obj: any, bad: any] | [obj: any, bad: any] | [esc: any] | [culprits: Module[]] | [url: URL] | [url: URL], traceback: LinkedList<StackTreeNode>, children: BaseBackolonError<keyof BackolonErrorArgs>[], options: ErrorOptions): ModuleNotFoundError
```
*Inherits 3 properties from `ImportError` — see [`ImportError`](../importerror.md)*
**Methods:**
- `toString(): string` — Returns a string representation of an object.

### `CircularImportError`
The module tried to (directly or indirectly) import itself.
*extends `ImportError`*
```ts
constructor(message: keyof BackolonErrorArgs, offense: [name: string] | [name: string] | [name: string] | [target: any] | [target: any] | [value: any] | [op: string, left: any, right: any] | [left: any, right: any] | [op: string, obj: any] | [op: string, left: any, right: any] | [left: any, right: any] | [obj: any] | [obj: any, parents: any[]] | [name: Identifier] | [name: Identifier] | [name: Identifier] | [] | [name: Identifier] | [obj: any] | [obj: any] | [obj: any] | [obj: any] | [guard: any] | [form: CSTNode<any>] | [node: CSTNode<any>] | [node: CSTNode<any>] | [obj: any] | [obj: any] | [obj: any, bad: any] | [obj: any, bad: any] | [esc: any] | [culprits: Module[]] | [url: URL] | [url: URL], traceback: LinkedList<StackTreeNode>, children: BaseBackolonError<keyof BackolonErrorArgs>[], options: ErrorOptions): CircularImportError
```
*Inherits 3 properties from `ImportError` — see [`ImportError`](../importerror.md)*
**Methods:**
- `toString(): string` — Returns a string representation of an object.

### `MathError`
Error regarding mathematical operations
*extends `BValueError`*
```ts
constructor(message: keyof BackolonErrorArgs, offense: [name: string] | [name: string] | [name: string] | [target: any] | [target: any] | [value: any] | [op: string, left: any, right: any] | [left: any, right: any] | [op: string, obj: any] | [op: string, left: any, right: any] | [left: any, right: any] | [obj: any] | [obj: any, parents: any[]] | [name: Identifier] | [name: Identifier] | [name: Identifier] | [] | [name: Identifier] | [obj: any] | [obj: any] | [obj: any] | [obj: any] | [guard: any] | [form: CSTNode<any>] | [node: CSTNode<any>] | [node: CSTNode<any>] | [obj: any] | [obj: any] | [obj: any, bad: any] | [obj: any, bad: any] | [esc: any] | [culprits: Module[]] | [url: URL] | [url: URL], traceback: LinkedList<StackTreeNode>, children: BaseBackolonError<keyof BackolonErrorArgs>[], options: ErrorOptions): MathError
```
*Inherits 3 properties from `BValueError` — see [`BValueError`](../bvalueerror.md)*
**Methods:**
- `toString(): string` — Returns a string representation of an object.

### `DivideByZeroError`
Doing something that would produce an indeterminate form, including division
by zero, but also including things such as trying to invert a singular
matrix.
*extends `MathError`*
```ts
constructor(message: keyof BackolonErrorArgs, offense: [name: string] | [name: string] | [name: string] | [target: any] | [target: any] | [value: any] | [op: string, left: any, right: any] | [left: any, right: any] | [op: string, obj: any] | [op: string, left: any, right: any] | [left: any, right: any] | [obj: any] | [obj: any, parents: any[]] | [name: Identifier] | [name: Identifier] | [name: Identifier] | [] | [name: Identifier] | [obj: any] | [obj: any] | [obj: any] | [obj: any] | [guard: any] | [form: CSTNode<any>] | [node: CSTNode<any>] | [node: CSTNode<any>] | [obj: any] | [obj: any] | [obj: any, bad: any] | [obj: any, bad: any] | [esc: any] | [culprits: Module[]] | [url: URL] | [url: URL], traceback: LinkedList<StackTreeNode>, children: BaseBackolonError<keyof BackolonErrorArgs>[], options: ErrorOptions): DivideByZeroError
```
*Inherits 3 properties from `MathError` — see [`MathError`](../matherror.md)*
**Methods:**
- `toString(): string` — Returns a string representation of an object.
