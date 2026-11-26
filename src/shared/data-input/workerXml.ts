import { SaxesParser } from 'saxes';
import type { WorkbookXmlNode, WorkbookXmlParser } from './xlsxReader';

class Element implements WorkbookXmlNode {
  readonly content: Array<Element | string> = [];
  constructor(readonly localName: string, private readonly attributes: Record<string, string>) {}

  get children(): Element[] {
    return this.content.filter((child): child is Element => typeof child !== 'string');
  }

  get textContent(): string {
    return this.content.map((child) => typeof child === 'string' ? child : child.textContent).join('');
  }

  getAttribute(name: string): string | null {
    return this.attributes[name] ?? null;
  }

  getElementsByTagNameNS(_namespace: '*', name: string): Element[] {
    const matches: Element[] = [];
    const visit = (element: Element) => {
      for (const child of element.content) {
        if (typeof child === 'string') continue;
        if (child.localName === name) matches.push(child);
        visit(child);
      }
    };
    visit(this);
    return matches;
  }
}

export const parseWorkerXml: WorkbookXmlParser = (text) => {
  let documentElement: Element | null = null;
  const parents: Element[] = [];
  const parser = new SaxesParser({ xmlns: true });
  parser.on('opentag', (tag) => {
    if (parents.length >= 64) throw new Error('A estrutura do XLSX está aninhada demais.');
    const attributes: Record<string, string> = Object.create(null);
    for (const attribute of Object.values(tag.attributes)) attributes[attribute.name] = attribute.value;
    const element = new Element(tag.local, attributes);
    const parent = parents.at(-1);
    if (parent) parent.content.push(element);
    else documentElement = element;
    parents.push(element);
  });
  parser.on('closetag', () => { parents.pop(); });
  const addText = (content: string) => { parents.at(-1)?.content.push(content); };
  parser.on('text', addText);
  parser.on('cdata', addText);
  parser.on('doctype', () => { throw new Error('A declaração DOCTYPE não é suportada no XLSX.'); });
  parser.write(text).close();
  return {
    documentElement,
    getElementsByTagNameNS(namespace, name) {
      if (!documentElement) return [];
      return [...(documentElement.localName === name ? [documentElement] : []), ...documentElement.getElementsByTagNameNS(namespace, name)];
    },
  };
};
