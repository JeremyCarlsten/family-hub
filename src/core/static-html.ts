import { isValidElement, type ReactNode } from 'react';

const UNITLESS = new Set(['flex', 'flexGrow', 'flexShrink', 'fontWeight', 'lineHeight', 'opacity', 'zIndex', 'order']);
const VOID = new Set(['meta', 'link', 'br', 'hr', 'img', 'input']);
const ATTR_NAMES: Record<string, string> = {
  className: 'class',
  htmlFor: 'for',
  charSet: 'charset',
  // SVG presentation attributes are hyphenated in markup.
  strokeWidth: 'stroke-width',
  strokeLinecap: 'stroke-linecap',
  strokeLinejoin: 'stroke-linejoin',
};

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');

function css(style: Record<string, string | number>): string {
  return Object.entries(style)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}:${typeof v === 'number' && !UNITLESS.has(k) ? `${v}px` : v}`)
    .join(';');
}

/**
 * Serialize a tree of intrinsic elements and plain function components to static HTML.
 * Enough for the Dashboard layout (which must stay Satori-compatible anyway) without
 * pulling a server renderer into the app bundle.
 */
export function toStaticHtml(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return escape(String(node));
  if (Array.isArray(node)) return node.map(toStaticHtml).join('');
  if (!isValidElement(node)) throw new Error('unsupported node');

  const { type } = node;
  const props = node.props as Record<string, unknown> & { children?: ReactNode };
  if (typeof type === 'function') return toStaticHtml((type as (p: unknown) => ReactNode)(props));
  if (typeof type !== 'string') return toStaticHtml(props.children);

  const attrs = Object.entries(props)
    .filter(([k, v]) => k !== 'children' && v !== undefined && v !== null && v !== false)
    .map(([k, v]) => {
      const name = ATTR_NAMES[k] ?? k;
      const value = k === 'style' ? css(v as Record<string, string | number>) : v === true ? '' : String(v);
      return value === '' && v === true ? ` ${name}` : ` ${name}="${escape(value)}"`;
    })
    .join('');
  if (VOID.has(type)) return `<${type}${attrs}>`;
  return `<${type}${attrs}>${toStaticHtml(props.children)}</${type}>`;
}
