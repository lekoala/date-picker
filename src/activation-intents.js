/**
 * Activation outcome carried by calendar activation events. `id` is the
 * host's generation for host-owned intents (`host: true`); programmatic
 * activations carry a synthetic `id: 0` outcome. The calendar marks the
 * outcome `rejected` when its own generation supersedes the activation
 * (e.g. a `dateactivate` listener assigned `value`), and the picker reads
 * that verdict in its deferred commit — a superseded activation emits no
 * commit event.
 * @typedef {{id: number, host?: boolean, rejected?: boolean}} PickIntent
 */

/**
 * Package-internal: the host intent each activation event carries. A host
 * (`date-picker`) hands its intent to the next activation through the
 * calendar's `_attachHostIntent()`; `activateDate()` takes it synchronously
 * and tags the events it dispatches, so a late response is matched to its
 * own interaction, never to an earlier or later activation of the same date.
 * @type {WeakMap<Event, PickIntent>}
 */
export const activationIntents = new WeakMap();
