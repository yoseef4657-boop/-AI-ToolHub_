import type { CategoryId, ToolCategory, ToolDef } from '../types';
import { TOOLS_PART_A } from './toolsCatalogA';
import { TOOLS_PART_B } from './toolsCatalogB';

export const TOOL_CATEGORIES: ToolCategory[] = [
  {
    id: 'data-analysis',
    title: 'تحليل البيانات والإحصاء',
    shortTitle: 'تحليل البيانات',
    description: 'قراءة الجداول، كشف الأنماط والقيم الشاذة، حساب المؤشرات، وتفسير الأرقام.',
    defaultInputMode: 'data',
  },
  {
    id: 'data-cleaning',
    title: 'ترتيب وتنظيف البيانات',
    shortTitle: 'تنظيف البيانات',
    description: 'توحيد التنسيق، إزالة التكرار، تحويل CSV و JSON، واستخراج الحقول المهيكلة.',
    defaultInputMode: 'data',
  },
  {
    id: 'files-vision',
    title: 'الملفات والوثائق والتصوير',
    shortTitle: 'الملفات والتصوير',
    description: 'قراءة الصور والمستندات (OCR)، تصنيف الفواتير، وتصميم هياكل الأرشفة الآمنة.',
    defaultInputMode: 'text',
  },
  {
    id: 'web-apps',
    title: 'بناء الويب والتطبيقات والمتصفحات',
    shortTitle: 'الويب والتطبيقات',
    description: 'تخطيط وبناء صفحات، متصفحات ذكية، لوحات تحكم، وحاسبات تفاعلية.',
    defaultInputMode: 'text',
  },
  {
    id: 'writing-editing',
    title: 'الكتابة والتحرير والصياغة',
    shortTitle: 'الكتابة والتحرير',
    description: 'تدقيق إملائي، تلخيص، إعادة صياغة احترافية، وكتابة خطابات ومراسلات.',
    defaultInputMode: 'text',
  },
  {
    id: 'translation-lang',
    title: 'الترجمة واللغات',
    shortTitle: 'الترجمة واللغات',
    description: 'ترجمة سياقية متعددة اللغات، تعريب واجهات، ومدقق قواعد ومعاجم.',
    defaultInputMode: 'text',
  },
  {
    id: 'coding-automation',
    title: 'البرمجة والأتمتة',
    shortTitle: 'البرمجة والأتمتة',
    description: 'كتابة وشرح وتصحيح الكود، SQL، سكربتات تنظيم الملفات، والأتمتة.',
    defaultInputMode: 'code',
  },
  {
    id: 'business-finance',
    title: 'الأعمال والمالية والمشاريع',
    shortTitle: 'الأعمال والمالية',
    description: 'خطط عمل، نقطة تعادل، عروض أسعار، ميزانيات، وإجراءات تشغيل قياسية.',
    defaultInputMode: 'text',
  },
  {
    id: 'marketing-content',
    title: 'التسويق والمحتوى',
    shortTitle: 'التسويق والمحتوى',
    description: 'خطط محتوى، إعلانات واضحة، دراسات حالة، SEO، ورسائل بريدية.',
    defaultInputMode: 'text',
  },
  {
    id: 'study-productivity',
    title: 'الدراسة والبحث والإنتاجية',
    shortTitle: 'الدراسة والإنتاجية',
    description: 'تلخيص محاضرات، بطاقات مراجعة، جداول مذاكرة، وخطط تنظيم يومية.',
    defaultInputMode: 'text',
  },
];

const CATEGORY_SYSTEM_PREFIX: Record<CategoryId, string> = {
  'data-analysis': 'أنت محلل بيانات وخبير إحصاء عملي.',
  'data-cleaning': 'أنت مهندس جودة وتنظيف وهيكلة بيانات.',
  'files-vision': 'أنت خبير أرشفة رقمية وفحص ضوئي وتصنيف ملفات غير تدميري.',
  'web-apps': 'أنت مهندس واجهات ومطور ويب وتطبيقات عربية متجاوبة (RTL).',
  'writing-editing': 'أنت محرر وكاتب عربي محترف يتقن الوضوح والإيجاز.',
  'translation-lang': 'أنت مترجم ولغوي محترف يراعي الدقة والسياق الثقافي.',
  'coding-automation': 'أنت مهندس برمجيات وأتمتة يكتب شيفرات آمنة ونظيفة.',
  'business-finance': 'أنت مستشار أعمال ومالية وإدارة مشاريع عملي.',
  'marketing-content': 'أنت استراتيجي محتوى وتسويق رقمي يعتمد على الفائدة الحقيقية.',
  'study-productivity': 'أنت خبير تعلم وتنظيم وإنتاجية شخصية.',
};

const ALL_RAW = { ...TOOLS_PART_A, ...TOOLS_PART_B };

export const TOOLS_CATALOG: ToolDef[] = (() => {
  const list: ToolDef[] = [];
  let index = 1;

  for (const cat of TOOL_CATEGORIES) {
    const items = ALL_RAW[cat.id] || [];
    for (const item of items) {
      const inputMode = item.mode || cat.defaultInputMode;
      const outputFormat = item.format || 'markdown';
      const placeholder =
        inputMode === 'image'
          ? 'أرفق صورة المستند أو التقطها بالكاميرا، ويمكنك إضافة ملاحظة إضافية هنا...'
          : inputMode === 'data'
          ? 'الصق بيانات CSV أو JSON أو أرقامك هنا، أو ارفع ملف جدول من الزر أدناه...'
          : inputMode === 'code'
          ? 'الصق الكود أو صف الأداة واللغة المطلوبة بدقة...'
          : 'اكتب النص أو تفاصيل المهمة المطلوبة هنا...';

      list.push({
        id: `${cat.id}-${index}`,
        index,
        categoryId: cat.id,
        name: item.name,
        description: item.desc,
        inputMode,
        outputFormat,
        placeholder,
        exampleInput: item.example,
        systemPrompt: `${CATEGORY_SYSTEM_PREFIX[cat.id]} المهمة المحددة: "${item.name}". الهدف: ${item.desc} قدّم نتيجة دقيقة ومرتبة وعملية مباشرة باللغة العربية.`,
      });
      index++;
    }
  }
  return list;
})();

export const CATEGORY_MAP = new Map(TOOL_CATEGORIES.map((c) => [c.id, c]));
export const TOOL_MAP = new Map(TOOLS_CATALOG.map((t) => [t.id, t]));
