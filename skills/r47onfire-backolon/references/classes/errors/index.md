# errors

| Class | Description |
|-------|-------------|
| [BaseBackolonError](base-backolon-error.md) | Generic base class for an error thrown by a Backolon program. |
| [RuntimeError](runtime-error.md) | Something very unexpected went wrong. |
| [KeyboardInterrupt](keyboard-interrupt.md) | The user pressed the stop button. |
| [RecursionError](recursion-error.md) | The call stack ran out: unbounded recursion. |
| [BackolonError](backolon-error.md) | Base for all normal errors. |
| [BTypeError](b-type-error.md) | Wrong type of value (e.g. expected a number, got string). |
| [ValueError](value-error.md) | Correct type, but invalid in some other way (e.g. repeating a sequence a
non-integer number of times). |
| [NameError](name-error.md) | Variable not found. |
| [LookupError](lookup-error.md) | Base for failed lookups of an item of a collection.

TODO: expose this in some kind of "types" module? |
| [KeyError](key-error.md) | A mapping has no such key. |
| [IndexError](index-error.md) | A sequence index is out of range. |
| [AttributeError](attribute-error.md) | An object has no such attribute. |
| [EOFError](eof-error.md) | Input ended where more was expected. |
| [BSyntaxError](b-syntax-error.md) | Unparseable syntax or bad usage. |
| [NotImplementedError](not-implemented-error.md) | Function is not implemented. |
| [ImportError](import-error.md) | Base class for errors that occur when importing a module. |
| [ModuleNotFoundError](module-not-found-error.md) | The requested module doesn't exist. |
| [CircularImportError](circular-import-error.md) | The module tried to (directly or indirectly) import itself. |
| [MathError](math-error.md) | Error regarding mathematical operations |
| [OverflowError](overflow-error.md) | Result too large to represent |
| [DivideByZeroError](divide-by-zero-error.md) | Doing something that would produce an indeterminate form, including division
by zero, but also including things such as trying to invert a singular
matrix. |