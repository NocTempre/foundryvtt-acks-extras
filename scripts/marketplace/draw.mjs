// @ts-check
/**
 * Draw an element afresh from markup whose words are already escaped.
 * @param {Element} element
 * @param {string} html
 */
export function drawHtml(element, html) {
  const drawn = /** @type {HTMLTemplateElement} */ (foundry.utils.parseHTML(`<template>${html}</template>`));
  element.replaceChildren(drawn.content);
}
