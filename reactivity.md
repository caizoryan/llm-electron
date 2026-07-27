# Reactivity System Guide

This document describes the lightweight, custom reactivity system used in the frontend. The three core building blocks are:

- `reactive(value)` from `src/frontend/lib/chowk.js`
- `memo(fn, deps)` from `src/frontend/lib/chowk.js`
- `dom(...)` from `src/frontend/lib/dom.js`

They are intentionally tiny and have a few sharp edges. This guide explains how they work, how to use them, and common gotchas.

---

## 1. `reactive(initialValue)`

Creates a reactive signal. Returns an object with these methods/properties:

| Member | Description |
|--------|-------------|
| `.value()` | Read current value. **Must be called.** |
| `.next(updater)` | Set a new value. Accepts either a raw value or a function `(current) => next`. |
| `.subscribe(fn)` | Register a callback that runs whenever the value changes. Returns an unsubscribe function. |
| `.isReactive` | Always `true`. Used by `dom()` to detect reactive contents/attributes. |

### Example

```js
import { reactive } from './lib/chowk.js';

const count = reactive(0);

console.log(count.value()); // 0

count.next(5);
count.next(v => v + 1);

const unsub = count.subscribe(v => console.log('count is', v));
count.next(10); // logs "count is 10"
unsub();
```

### How updates work

- If the new value is a `number` or `string` and equals the old value, subscribers are **not** notified.
- For objects/arrays, equality is not checked; every `.next()` always notifies subscribers.
- The subscriber callback receives the **new value** as its argument.

### Important

- `.subscribe()` does **not** call the callback immediately with the current value. It only fires on future changes.
- If you need an immediate run, call your handler manually after subscribing.

---

## 2. `memo(fn, deps)`

Creates a derived/computed reactive value. It runs `fn` once immediately, then re-runs whenever any dependency changes.

| Member | Description |
|--------|-------------|
| `.value()` | Read current memoized value. |
| `.subscribe(fn)` | Register a callback that runs whenever the memoized value changes. **Does not return an unsubscribe function.** |
| `.isReactive` | Always `true`. |

### Example

```js
import { reactive, memo } from './lib/chowk.js';

const firstName = reactive('Ada');
const lastName = reactive('Lovelace');

const fullName = memo(
  () => `${firstName.value()} ${lastName.value()}`,
  [firstName, lastName]
);

fullName.subscribe(name => console.log('full name:', name));

firstName.next('Grace'); // logs "full name: Grace Lovelace"
```

### How it works

1. `fn()` runs once to produce the initial value.
2. Each dependency in `deps` is subscribed to.
3. Whenever any dependency changes, `fn()` runs again and the new value is pushed to all memo subscribers.

### Important

- `memo()` re-runs for **every** dependency change. If multiple deps change at once, `fn()` will run multiple times in a row.
- `.subscribe()` on a memo does **not** return an unsubscribe function. Once subscribed, the callback stays registered for the lifetime of the memo.
- `memo()` does not skip duplicate values. Even if `fn()` returns the same string/object as before, subscribers are still notified.

---

## 3. `dom(tag, ...contents)`

A helper that builds DOM elements from a compact tagged-array syntax. It also understands reactive values and will automatically update the DOM when they change.

### Basic syntax

```js
import { dom } from './lib/dom.js';

const el = dom(['div.my-class', { id: 'my-id' }, 'Hello world']);
// Creates: <div class="my-class" id="my-id">Hello world</div>
```

### Tag string shorthand

```js
dom('.foo')                 // <div class="foo"></div>
dom('span.bar')             // <span class="bar"></span>
dom('button#submit.primary') // <button id="submit" class="primary"></button>
```

If the first argument is already a DOM node, it is returned as-is.

### Children

Children can be:

- Strings or numbers (converted to text nodes)
- Arrays (recursively processed)
- DOM nodes
- Reactive values (`reactive` or `memo`)

### Attributes

Attributes are passed as plain objects. Values can be:

- Primitives → set as attribute
- Functions → assigned as DOM properties (`el.onclick = fn`)
- Reactive values → attribute is updated on every change

```js
const label = reactive('Click me');
const disabled = reactive(false);

const btn = dom(['button', {
  title: label,
  disabled: disabled,
  onclick: () => console.log('clicked')
}]);

label.next('Submit'); // updates title attribute automatically
disabled.next(true);  // updates disabled attribute automatically
```

### Reactive text children

```js
const name = reactive('Ada');
const el = dom(['p', 'Hello, ', name]);
// <p>Hello, Ada</p>

name.next('Grace'); // text node updates to "Hello, Grace"
```

### Reactive element children

If a reactive value resolves to an array whose first item is a string, `dom()` treats it as a new element spec and replaces the element on each change.

```js
const card = reactive(['div.card', 'Card A']);
const container = dom(['div', card]);

card.next(['div.card', 'Card B']); // the card element is replaced
```

### Reactive arrays of children

If a reactive value resolves to an array of arrays, `dom()` treats it as a list of elements and performs a naive diff:

```js
const items = reactive([
  ['li', 'one'],
  ['li', 'two'],
]);

const list = dom(['ul', items]);

items.next([
  ['li', 'one'],
  ['li', 'two'],
  ['li', 'three'], // appended
]);
```

The diff is length-based: extra old nodes are removed, shared indices are replaced in place, and extra new nodes are appended. This works fine for append-only or stable-order lists but is not a proper key-based diff.

---

## 4. `.subscribe`

`.subscribe()` is available on both `reactive` and `memo`. It is the escape hatch for side effects that are not handled automatically by `dom()`.

### Reactive subscriptions

```js
const running = reactive(false);

const unsub = running.subscribe((isRunning) => {
  indicator.classList.toggle('active', isRunning);
});
```

### Memo subscriptions

```js
const isVisible = memo(() => count.value() > 0, [count]);

isVisible.subscribe((visible) => {
  console.log('visible:', visible);
});
```

### Important differences

| | `reactive.subscribe` | `memo.subscribe` |
|---|----------------------|------------------|
| Called immediately? | No | No |
| Returns unsubscribe? | Yes (`() => delete subs[id]`) | No |
| Deduplicates? | Yes, for strings/numbers | No |

Because `memo.subscribe` does not return an unsubscribe function, be careful creating memos inside loops or frequently recreated components — subscriptions accumulate and can leak.

---

## 5. Common Patterns from the Codebase

### Live assistant message content

```js
const currentMessageContent = reactive('');
const currentMessageReasoning = reactive('');

const messageEl = createSessionItemElement(
  MessageRole.ASSISTANT,
  createNarrativizationBlock(currentMessageReasoning),
  memo(() => MD(currentMessageContent.value()), [currentMessageContent])
);
```

`MD(...)` re-renders markdown every time the content changes, and the result is inserted as the message body.

### Toggling visibility

```js
const isOpen = reactive(true);
const isEmpty = memo(() => reasoning.value() === '', [reasoning]);

dom(['div.block', { hide: isEmpty, open: isOpen }, ...]);
```

`hide` and `open` attributes update automatically when the memos change.

### Imperative class toggling

```js
const indicator = dom(['span.agent-running-indicator']);
state.isAgentRunning.subscribe((running) => {
  indicator.classList.toggle('active', running);
});
```

Use `.subscribe()` when you need to apply changes that `dom()` cannot express directly.

---

## 6. Gotchas & Best Practices

1. **Always call `.value()`**  
   Reactive values are objects; the actual data is behind `.value()`. Forgetting it is the most common bug.

2. **`.subscribe()` is lazy**  
   It does not call your handler with the current value. Call it yourself if needed.

3. **Memo subscribers cannot be unsubscribed**  
   Avoid creating memos in functions that run many times unless you intentionally want cumulative subscriptions.

4. **Memo runs once per dependency change**  
   If you update two deps in sequence, the memo re-runs twice. Batch related updates in a single `.next()` where possible, or accept the extra runs.

5. **Objects/arrays are not deduplicated**  
   `reactive.next({})` always notifies, even if the contents look the same.

6. **Reactive children in `dom()` are replaced, not patched in place**  
   For element/array reactive children, `dom()` replaces the whole subtree on change. Keep the subtree small to avoid flashing or losing focus.

7. **DOM updates for reactive attributes keep subscriptions alive on detached nodes**  
   The code notes this as a known issue: reactive attribute subscribers are not cleaned up when the element is removed. Avoid repeatedly creating and discarding reactive-attribute nodes.

8. **No key-based list diffing**  
   Reactive arrays are diffed by index/length only. Avoid reordering or filtering lists unless you can accept full node replacement.

9. **String/number equality check in `reactive.next`**  
   Useful for avoiding unnecessary work, but surprising if you rely on side effects firing every time.

10. **Use `memo()` for derived UI values, `subscribe()` for side effects**  
    Keep `dom()` doing the rendering, `memo()` computing derived reactive values, and `.subscribe()` for non-DOM side effects.

---

## 7. Minimal Example

```js
import { dom } from './lib/dom.js';
import { reactive, memo } from './lib/chowk.js';

const first = reactive('Ada');
const last = reactive('Lovelace');
const greeting = memo(() => `Hello, ${first.value()} ${last.value()}!`, [first, last]);

const input = (label, signal) => dom(['label', label, ['input', {
  value: signal,
  oninput: (e) => signal.next(e.target.value)
}]]);

const app = dom(['div',
  input('First: ', first),
  input('Last: ', last),
  ['p', greeting]
]);

document.body.appendChild(app);
```

This creates two reactive inputs, a derived greeting, and updates the DOM automatically as the user types.
