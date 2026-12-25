/*! Archilok © 2026 RodriMP14. Todos los derechos reservados. No se puede copiar ni reutilizar sin permiso: https://rodrimp14.github.io/Archilok/terminos.html */
/**
 * Integra en la página las anotaciones y los campos de formulario rellenados.
 *
 * Un visor los pinta siempre por encima del contenido: si no se integran, lo que
 * se tapa o se borra en el editor reaparece en el archivo guardado.
 */
(function (Caja) {
  'use strict';

  // Enlaces y notas emergentes no son contenido visible: se quedan como están.
  const FLATTENABLE = new Set([
    'FreeText', 'Ink', 'Stamp', 'Highlight', 'Underline', 'StrikeOut', 'Squiggly',
    'Square', 'Circle', 'Line', 'Polygon', 'PolyLine', 'Caret', 'Redact', 'Watermark',
  ]);
  const HIDDEN = 2 | 32; // Oculta | No se ve en pantalla
  const PUSH_BUTTON = 1 << 16;

  const nameOf = (text) => PDFLib.PDFName.of(text);
  const textOf = (value) => (value instanceof PDFLib.PDFName ? value.decodeText() : '');

  /** Los campos heredan del padre lo que no dicen ellos. */
  function inherited(dict, key) {
    for (let node = dict, depth = 0; node && depth < 20; node = node.lookup(nameOf('Parent')), depth += 1) {
      const value = node.lookup(nameOf(key));
      if (value) return value;
    }
    return undefined;
  }

  function isFilled(widget) {
    const { PDFString, PDFHexString, PDFArray, PDFNumber } = PDFLib;
    const type = textOf(inherited(widget, 'FT'));
    const value = inherited(widget, 'V');
    if (type === 'Btn') {
      const flags = inherited(widget, 'Ff');
      if (flags instanceof PDFNumber && flags.asNumber() & PUSH_BUTTON) return false;
      const state = textOf(value) || textOf(widget.lookup(nameOf('AS')));
      return Boolean(state) && state !== 'Off';
    }
    if (value instanceof PDFString || value instanceof PDFHexString) return Boolean(value.decodeText().trim());
    if (value instanceof PDFArray) return value.size() > 0;
    return type === 'Sig' && Boolean(value);
  }

  /** Referencia al dibujo que muestra la anotación, o null si no tiene. */
  function appearanceOf(doc, annotation) {
    const { PDFDict, PDFStream, PDFRef } = PDFLib;
    const appearances = annotation.lookup(nameOf('AP'));
    if (!(appearances instanceof PDFDict)) return null;
    let raw = appearances.get(nameOf('N'));
    const states = doc.context.lookup(raw);
    if (states instanceof PDFDict) raw = states.get(annotation.lookup(nameOf('AS')) || nameOf('Off'));
    const stream = raw && doc.context.lookup(raw);
    if (!(stream instanceof PDFStream)) return null;
    return { ref: raw instanceof PDFRef ? raw : doc.context.register(stream), dict: stream.dict };
  }

  const numbers = (array) => (array instanceof PDFLib.PDFArray
    ? array.asArray().map((_, i) => array.lookup(i)?.asNumber?.() ?? 0) : null);

  function rectOf(annotation) {
    const rect = numbers(annotation.lookup(nameOf('Rect')));
    if (rect?.length !== 4) return null;
    const [x0, y0, x1, y1] = rect;
    return { x: Math.min(x0, x1), y: Math.min(y0, y1), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0) };
  }

  /** Coloca el dibujo en su recuadro como manda la norma (ISO 32000, 12.5.5). */
  function placeAppearance({ dict }, rect) {
    const [x0, y0, x1, y1] = numbers(dict.lookup(nameOf('BBox'))) || [0, 0, rect.width, rect.height];
    const [a, b, c, d, e, f] = numbers(dict.lookup(nameOf('Matrix'))) || [1, 0, 0, 1, 0, 0];
    const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => [a * x + c * y + e, b * x + d * y + f]);
    const left = Math.min(...corners.map(([x]) => x));
    const bottom = Math.min(...corners.map(([, y]) => y));
    const width = Math.max(...corners.map(([x]) => x)) - left;
    const height = Math.max(...corners.map(([, y]) => y)) - bottom;
    const scaleX = width ? rect.width / width : 1;
    const scaleY = height ? rect.height / height : 1;
    return [scaleX, 0, 0, scaleY, rect.x - left * scaleX, rect.y - bottom * scaleY];
  }

  /** Hay formularios que guardan el valor sin dibujarlo y lo dejan para el visor. */
  function drawMissingFields(doc, widgets) {
    const pending = widgets.filter((widget) => !appearanceOf(doc, widget));
    if (!pending.length) return;
    try {
      const form = doc.getForm();
      const font = form.getDefaultFont();
      for (const field of form.getFields()) {
        if (!field.acroField.getWidgets().some(({ dict }) => pending.includes(dict))) continue;
        try {
          field.defaultUpdateAppearances?.(font);
        } catch (error) {
          console.warn(`No se pudo dibujar el campo «${field.getName()}»:`, error);
        }
      }
    } catch (error) {
      console.warn('El formulario no se pudo leer:', error);
    }
  }

  /** Quita del formulario los campos que ya no tienen recuadro en ninguna página. */
  function pruneFields(doc, removed) {
    const { PDFDict, PDFArray } = PDFLib;
    const form = doc.catalog.lookup(nameOf('AcroForm'));
    const fields = form instanceof PDFDict && form.lookup(nameOf('Fields'));
    if (!(fields instanceof PDFArray)) return;
    const prune = (list, depth) => {
      for (let i = list.size() - 1; i >= 0; i -= 1) {
        const node = list.lookup(i);
        const kids = node instanceof PDFDict && node.lookup(nameOf('Kids'));
        if (kids instanceof PDFArray && kids.size() && depth < 20) {
          prune(kids, depth + 1);
          if (!kids.size()) list.remove(i);
        } else if (removed.has(node)) {
          list.remove(i);
        }
      }
    };
    prune(fields, 0);
    if (!fields.size()) doc.catalog.delete(nameOf('AcroForm'));
  }

  /** Integra en `page` las anotaciones que cumplan `accept(dict, tipo, recuadro)`. */
  function flattenPage(doc, page, accept) {
    const { PDFDict, PDFArray, PDFNumber } = PDFLib;
    const list = page.node.lookup(nameOf('Annots'));
    const removed = new Set();
    if (!(list instanceof PDFArray)) return removed;

    const chosen = [];
    for (let i = 0; i < list.size(); i += 1) {
      const dict = list.lookup(i);
      if (!(dict instanceof PDFDict) || dict.lookup(nameOf('OC'))) continue;
      const flags = dict.lookup(nameOf('F'));
      if (flags instanceof PDFNumber && flags.asNumber() & HIDDEN) continue;
      const rect = rectOf(dict);
      const type = textOf(dict.lookup(nameOf('Subtype')));
      if (rect && accept(dict, type, rect)) chosen.push({ dict, type, rect });
    }
    drawMissingFields(doc, chosen.filter(({ type, dict }) => type === 'Widget' && isFilled(dict)).map(({ dict }) => dict));

    for (const { dict, type, rect } of chosen) {
      const appearance = appearanceOf(doc, dict);
      if (!appearance && !(type === 'Widget' && (!isFilled(dict) || textOf(inherited(dict, 'FT')) === 'Btn'))) continue;
      if (appearance) {
        appearance.dict.set(nameOf('Type'), nameOf('XObject'));
        appearance.dict.set(nameOf('Subtype'), nameOf('Form'));
        const operators = [PDFLib.pushGraphicsState()];
        if (type === 'Highlight') { // Los visores lo funden con el texto aunque el dibujo no lo pida.
          const blend = doc.context.obj({ Type: 'ExtGState', BM: 'Multiply' });
          operators.push(PDFLib.setGraphicsState(page.node.newExtGState('GS', blend)));
        }
        operators.push(
          PDFLib.concatTransformationMatrix(...placeAppearance(appearance, rect)),
          PDFLib.drawObject(page.node.newXObject('Anotacion', appearance.ref)),
          PDFLib.popGraphicsState(),
        );
        page.pushOperators(...operators);
      }
      removed.add(dict);
    }

    if (removed.size) {
      const kept = list.asArray().filter((_, i) => {
        const dict = list.lookup(i);
        return !removed.has(dict) && !(dict instanceof PDFDict && removed.has(dict.lookup(nameOf('Parent'))) && textOf(dict.lookup(nameOf('Subtype'))) === 'Popup');
      });
      page.node.set(nameOf('Annots'), doc.context.obj(kept));
      // Si algo más las menciona, que no arrastren una copia del texto.
      removed.forEach((dict) => ['Contents', 'RC', 'V', 'DV', 'AP'].forEach((key) => dict.delete(nameOf(key))));
    }
    return removed;
  }

  /**
   * Copia del PDF con las anotaciones y los campos rellenados ya integrados; los
   * campos vacíos siguen pudiéndose rellenar. Si no hay nada que integrar,
   * devuelve el mismo archivo. Con `fieldsOnly` solo integra los campos.
   */
  async function flattenPdf(file, { fieldsOnly = false } = {}) {
    const doc = await Caja.openPdf(file);
    const removed = new Set();
    for (const page of doc.getPages()) {
      flattenPage(doc, page, (dict, type) => (type === 'Widget' ? isFilled(dict) : !fieldsOnly && FLATTENABLE.has(type)))
        .forEach((dict) => removed.add(dict));
    }
    if (!removed.size) return file;
    pruneFields(doc, removed);
    await doc.flush();
    Caja.dropOrphans(doc);
    return new File([await doc.save({ updateFieldAppearances: false })], file.name, { type: 'application/pdf' });
  }

  /** Integra los campos vacíos que caen debajo de algo añadido: si no, lo taparían. */
  function flattenUnder(doc, page, boxes) {
    if (!boxes.length) return;
    const removed = flattenPage(doc, page, (dict, type, rect) => type === 'Widget' && boxes.some((box) =>
      box.left < rect.x + rect.width && box.right > rect.x && box.bottom < rect.y + rect.height && box.top > rect.y));
    if (removed.size) pruneFields(doc, removed);
  }

  Object.assign(Caja, { flattenPdf, flattenUnder });
})(window.Caja);
