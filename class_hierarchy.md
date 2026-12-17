- `object` - top type - base for all classes - implements the default
  `__getattribute__` and `__hash__` / `__eq__` / `__ne__` / comparison /
  `__bool__` - but not arithmetic values - if object defines `__hash__` method,
  `object.__setattribute__` enforces immutability
    - `type` - base for all metaclasses
        - `singleton` - base for all singleton types. The `__init_subclass__`
          constructs the instance and then sets the class `__instance__` to it;
          then it overrides `__new__` to always just return the `__instance__`
    - `NoneType` - unit type (metaclass=`singleton`)
        - `NoneHole` - has the hole absorption methods (also subclass of
          `types.Wrapper`)
    - `EmptyType` - placeholder to signify to argument machinery that default
      value is to be used (metaclass=`singleton`)
    - `DoneType` - sentinel at the end of iterators (metaclass=`singleton`)
    - `types.Number`
        - `int` - wraps JS `BigInt`
            - `bool` - wraps JS `Boolean` - specially returns `True` or `False`
              as a double-singleton thingy
        - `float` - wraps JS `Number`
    - `types.Collection` - abstract class (can't be instantiated)
        - `types.Sequence` - abstract class (can't be instantiated)
            - `str` - wraps JS `String`
            - `tuple` - wraps JS `Array`, but immutable
                - `list` - mutable tuple
            - `bytearray` - mutable bytes
                - `memoryview` - wraps JS `DataView`
            - `collections.Stack` - wraps a game-math `LinkedList`
        - `types.KeyedContainer` - abstract class (can't be instantiated)
            - `frozendict` - like a normal dict, but without mutation methods
                - `dict`
            - `frozenset` - like `frozendict[T, True]`
                - `set`
    - `types.BoundFunction` - bound member access
    - `types.KeywordArg` - wraps a value passed as a keyword argument
    - `types.SplatArg` - wraps an iterable splatted into a call's arguments
    - `types.OptionArg` - wraps a value passed as a command-line-style option
    - the empty argument is the `EmptyType` singleton, not a wrapper
    - `types.Code` - wraps a parse tree CST node - readonly struct
    - `types.Location` - a source span: the file it came from, plus start and
      end line/column
    - `types.Continuation` - a captured VM state (data stack, command stack,
      dynamic wind chain, current environment) that can be resumed later

- VM and VM state
    - `vm.State` - the running VM itself: data stack, command stack, current
      environment, traceback, and the most recent call
    - `vm.StackEntry` - one traceback frame: a name, a source `types.Location`,
      and a kind
    - `vm.StackCount` - a `vm.StackEntry` plus a repeat count; consecutive
      identical frames are compressed into a single `vm.StackCount`
    - `vm.DynamicWind` - one dynamic-wind frame: before/after thunks and a
      parent frame; the chain of these is part of what a `types.Continuation`
      captures
- FFI
    - `ffi.Value` - wraps a host JS value that is not otherwise boxed, so it can
      live in props and be passed around
    - `ffi.Promise` - wraps a JS `Promise`, so async host functions can be
      awaited from JEB code
- (Backolon) IO
    - `io.Response` - (subclass of `bytes`) the result of a fetch: status,
      headers, and the body
    - `io.Storage` - a localStorage store, dict-like
    - `io.Database` - an IndexedDB database
- TODO: (Backolon) game standard library
    - `units.Quantity` (`float` subclass) - wraps hyperspace `Quantity` (though
      you have to create a `units.UnitSystem` manually and activate it with a
      context manager)
    - `types.Matrix` - wraps game-math `Matrix`
        - `mat2` - wraps game-math `Mat2`
        - `mat2x3` - wraps game-math `Mat23`
        - `mat3` - wraps game-math `Mat3`
        - `mat4` - wraps game-math `Mat4`
    - `types.Vector`
        - `vec2` - wraps game-math `Vec2`
        - `vec3` - wraps game-math `Vec3`
        - `quat` - wraps game-math `Quaternion`
