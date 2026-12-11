/**
 * Host activation intent carried by calendar activation events.
 * @typedef {{id: number}} PickIntent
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
