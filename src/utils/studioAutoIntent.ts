import type { StudioBuildAction } from '../types';

export type AutoStudioIntent =
  | StudioBuildAction
  | 'inspect_deconstruct'
  | 'inspect_features';

export interface DetectedIntent {
  intent: AutoStudioIntent;
  label: string;
  rebuildStyle?: string;
}

/**
 * Automatically determines what the user wants to do in the App Studio
 * from natural Arabic/English text — no manual tool tab selection needed.
 */
export function detectStudioIntent(
  rawText: string,
  hasCurrentProject: boolean
): DetectedIntent {
  const t = rawText.trim();
  const lower = t.toLowerCase();

  // Check if user pasted a website or YouTube URL
  if (/https?:\/\/[^\s<>"{}|\\^`[\]]+/i.test(t)) {
    const isYt = /(?:youtube\.com|youtu\.be)/i.test(t);
    return {
      intent: 'clone',
      label: isYt
        ? 'تحليل فيديو YouTube وبناء تطبيق مطابق بالتوازي'
        : 'تحليل الرابط وبناء تطبيق مشابه بالتوازي',
    };
  }

  // Check if user pasted raw HTML code directly
  const looksLikeHtml =
    /<!doctype\s+html|<html\b|<body\b|<script\b|<div\b[\s\S]*<\/div>/i.test(t) &&
    t.length > 60;

  if (looksLikeHtml) {
    if (/(?:فكك|تفكيك|حلل|تحليل|اشرح|كيف\s+يعمل|deconstruct|explain|analyze)/i.test(lower)) {
      return { intent: 'inspect_deconstruct', label: 'تفكيك الكود المرفق تلقائياً' };
    }
    if (/(?:اصلح|أصلح|صلح|خطأ|أخطاء|ثغرة|فحص|fix|bug|audit)/i.test(lower)) {
      return { intent: 'fix', label: 'فحص وإصلاح الكود تلقائياً' };
    }
    return { intent: 'clone', label: 'استنساخ الكود وبناء نسخة عربية تلقائياً' };
  }

  // Deconstruct / explain request (no rebuild)
  if (
    hasCurrentProject &&
    /(?:^|\s)(?:فكك|فكّك|تفكيك|حلل|حلّل|كيف\s+(?:يعمل|اتعامل|يشتغل|اتعمل)|اشرح\s+(?:التطبيق|الكود|العمل)|deconstruct|analyze|how\s+it\s+works)/i.test(
      lower
    ) &&
    !/(?:انسخ|استنسخ|اعد\s+بناء|أعد\s+بناء|clone|rebuild)/i.test(lower)
  ) {
    return { intent: 'inspect_deconstruct', label: 'تفكيك التطبيق تلقائياً' };
  }

  // Clone / copy app intent
  if (
    /(?:انسخ|استنسخ|نسخة\s+من|نسخه\s+من|مثل\s+تطبيق|شبيه\s+ب|زي\s+تطبيق|على\s+شكل|نفس\s+فكرة|clone|replicate|copy\s+app|like\s+)/i.test(
      lower
    )
  ) {
    return { intent: 'clone', label: 'استنساخ وبناء نسخة متكاملة' };
  }

  // Fix / debug / repair intent
  if (
    hasCurrentProject &&
    /(?:اصلح|أصلح|صلح|صلّح|تصليح|اصلاح|إصلاح|خطأ|أخطاء|اخطاء|مشكلة|مشاكل|معطل|خربان|ثغرة|أمان|امان|bug|fix|repair|debug|error)/i.test(
      lower
    )
  ) {
    return { intent: 'fix', label: 'فحص وإصلاح الأخطاء تلقائياً' };
  }

  // Rebuild intent
  if (
    hasCurrentProject &&
    /(?:اعد\s+بناء|أعد\s+بناء|اعادة\s+بناء|إعادة\s+بناء|ابني\s+من\s+جديد|من\s+الصفر|طور\s+التصميم|غيّر\s+الشكل|غير\s+الشكل|غير\s+التصميم|rebuild|redesign|rewrite|from\s+scratch)/i.test(
      lower
    )
  ) {
    let rebuildStyle = 'حديث وبسيط';
    if (/(?:داكن|ليلي|غامق|أسود|اسود|dark)/i.test(lower)) rebuildStyle = 'داكن احترافي';
    else if (/(?:هاتف|جوال|موبايل|mobile)/i.test(lower)) rebuildStyle = 'مُحسّن للهاتف';
    else if (/(?:تفاعلي|احترافي|متكامل|interactive)/i.test(lower)) rebuildStyle = 'تفاعلي كامل';
    return { intent: 'rebuild', label: `إعادة بناء تلقائية (${rebuildStyle})`, rebuildStyle };
  }

  // Suggest features only (no code write requested)
  if (
    hasCurrentProject &&
    /(?:شو\s+الميزات|ما\s+هي\s+الميزات|اقترح\s+ميزات|اعرض\s+الميزات|suggest\s+features|list\s+features)/i.test(
      lower
    ) &&
    !/(?:اضف|أضف|ضيف|add)/i.test(lower)
  ) {
    return { intent: 'inspect_features', label: 'تحليل واقتراح الميزات' };
  }

  // Add feature intent
  if (
    hasCurrentProject &&
    /(?:اضف|أضف|ضيف|زيادة\s+ميزة|ميزة\s+جديدة|مع\s+اضافة|مع\s+إضافة|ادمج|أدمج|add\s+feature|add\s+)/i.test(
      lower
    )
  ) {
    return { intent: 'add_feature', label: 'إضافة ميزة جديدة تلقائياً' };
  }

  if (hasCurrentProject) {
    return { intent: 'build', label: 'تحديث المشروع تلقائياً' };
  }

  return { intent: 'build', label: 'بناء تطبيق جديد متكامل' };
}

export interface HighlightToken {
  text: string;
  tone: 'plain' | 'comment' | 'tag' | 'attr' | 'string' | 'keyword';
}

/**
 * Lightweight, safe syntax tokenizer for HTML/CSS/JS lines.
 * Returns plain token descriptors rendered safely as JSX spans.
 */
export function tokenizeCodeLine(line: string): HighlightToken[] {
  const trimmed = line.trim();
  if (
    trimmed.startsWith('<!--') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/*') ||
    trimmed.startsWith('*')
  ) {
    return [{ text: line || ' ', tone: 'comment' }];
  }

  if (!line) return [{ text: ' ', tone: 'plain' }];

  const tokens: HighlightToken[] = [];
  const pattern =
    /(<\/?[a-zA-Z!][a-zA-Z0-9-]*|\/?>|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\b(?:const|let|var|function|return|if|else|for|while|async|await|try|catch|new|true|false|null|document|window|localStorage)\b|[a-zA-Z-]+(?==))/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(line)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ text: line.slice(lastIndex, match.index), tone: 'plain' });
    }
    const word = match[0];
    let tone: HighlightToken['tone'] = 'plain';
    if (word.startsWith('<') || word === '>' || word === '/>') {
      tone = 'tag';
    } else if (word.startsWith('"') || word.startsWith("'")) {
      tone = 'string';
    } else if (/^(?:const|let|var|function|return|if|else|for|while|async|await|try|catch|new|true|false|null|document|window|localStorage)$/.test(word)) {
      tone = 'keyword';
    } else {
      tone = 'attr';
    }
    tokens.push({ text: word, tone });
    lastIndex = match.index + word.length;
  }

  if (lastIndex < line.length) {
    tokens.push({ text: line.slice(lastIndex), tone: 'plain' });
  }

  return tokens;
}
