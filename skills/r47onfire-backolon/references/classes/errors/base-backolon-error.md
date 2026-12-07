# Classes

## errors

### `BaseBackolonError`
Generic base class for an error thrown by a Backolon program.
*extends `Error`*
```ts
constructor<T>(message?: T, offense: BackolonErrorArgs[T], traceback: LinkedList<StackTreeNode>, children: BaseBackolonError<keyof BackolonErrorArgs>[], options: ErrorOptions): BaseBackolonError<T>
```
**Properties:**
- `offense: BackolonErrorArgs[T]`
- `traceback: LinkedList<StackTreeNode>`
- `children: BaseBackolonError<keyof BackolonErrorArgs>[]`
**Methods:**
- `toString(): string` — Returns a string representation of an object.
