export function byId(id) {
  return document.getElementById(id);
}

export function node(tag, text, attributes = {}) {
  const element = document.createElement(tag);
  Object.assign(element, attributes);
  element.textContent = text;
  return element;
}
