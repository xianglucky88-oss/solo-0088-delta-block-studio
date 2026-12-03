import { byId } from './dom.js';

export function notice(message, failed = false) {
  const element = byId('notice');
  element.textContent = message;
  element.dataset.failed = String(failed);
}

export async function reportFailure(operation) {
  try {
    await operation();
  } catch (error) {
    notice(error.message, true);
  }
}
