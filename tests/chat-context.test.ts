import { describe, expect, it } from 'vitest';
import {
  classifyWorkersAiFailure,
  fitChatMessages,
  isReplyLikelyNonArabic,
  replyHasForeignScriptRuns,
  MAX_CHAT_HISTORY_CHARS,
  truncatePromptSection,
} from '../src/chat-context';

describe('chat context limits', () => {
  it('keeps the latest user question and the most recent history within budget', () => {
    const turns = [
      { role: 'user' as const, content: 'سؤال قديم'.repeat(20) },
      { role: 'assistant' as const, content: 'إجابة قديمة'.repeat(20) },
      { role: 'user' as const, content: 'سؤال حالي' },
    ];

    const fitted = fitChatMessages(turns, 80);
    expect(fitted.at(-1)).toEqual({ role: 'user', content: 'سؤال حالي' });
    expect(fitted.reduce((sum, turn) => sum + turn.content.length, 0)).toBeLessThanOrEqual(80);
    expect(fitted.length).toBeLessThanOrEqual(3);
  });

  it('limits a single oversized user turn without exceeding the requested budget', () => {
    const fitted = fitChatMessages([{ role: 'user', content: 'س'.repeat(100) }], 24);
    expect(fitted).toEqual([{ role: 'user', content: 'س'.repeat(24) }]);
  });

  it('caps a retrieved context section and marks the truncation', () => {
    const result = truncatePromptSection('معلومة'.repeat(30), 40);
    expect(result.length).toBeLessThanOrEqual(40);
    expect(result).toContain('[اختصار]');
  });

  it('uses a bounded default history budget', () => {
    const fitted = fitChatMessages([{ role: 'user', content: 'سؤال' }]);
    expect(fitted.reduce((sum, turn) => sum + turn.content.length, 0)).toBeLessThanOrEqual(MAX_CHAT_HISTORY_CHARS);
  });
});

describe('Arabic response validation', () => {
  it('detects non-Arabic output for an Arabic question', () => {
    expect(isReplyLikelyNonArabic('ما هو الفكر السياسي الإسلامي؟', 'for y puede una una ser una')).toBe(true);
  });

  it('keeps a proper Arabic answer and does not change English conversations', () => {
    expect(isReplyLikelyNonArabic('ما هو الفكر السياسي الإسلامي؟', 'الفكر السياسي الإسلامي يتناول علاقة الحكم بالمجتمع.')).toBe(false);
    expect(isReplyLikelyNonArabic('What is Islamic political thought?', 'It studies political ideas and governance.')).toBe(false);
  });

  it('treats an empty answer to an Arabic question as unusable', () => {
    expect(isReplyLikelyNonArabic('ما معنى الإمامة؟', '')).toBe(true);
  });
});

describe('Workers AI error classification', () => {
  it('recognizes context, quota, LoRA, model, and provider errors', () => {
    expect(classifyWorkersAiFailure(new Error('3006: request too large'))).toBe('context_limit');
    expect(classifyWorkersAiFailure(new Error('429 quota exceeded'))).toBe('quota_limit');
    expect(classifyWorkersAiFailure(new Error('5005 LoRA unsupported'))).toBe('lora_configuration');
    expect(classifyWorkersAiFailure(new Error('3042 invalid model'))).toBe('model_configuration');
    expect(classifyWorkersAiFailure(new Error('503 service unavailable'))).toBe('provider_unavailable');
    expect(classifyWorkersAiFailure(new Error('410 Gone: 5028 model was deprecated on 2026-11-20'))).toBe('model_configuration');
  });

  it('classifies unrecognized provider errors without exposing their text', () => {
    expect(classifyWorkersAiFailure(new Error('unclassified provider failure'))).toBe('unknown');
  });
});

describe('foreign script pollution guard', () => {
  it('flags an Arabic reply that carries foreign-script word runs', () => {
    expect(replyHasForeignScriptRuns('يُطبق العدل يapply على جميع الرعية، ويراعي كل forme من أشكال القهر')).toBe(true);
    expect(replyHasForeignScriptRuns('هذا النظام هو seul moyen لتحقيق الاستقرار ورفاهية الناس')).toBe(true);
    expect(replyHasForeignScriptRuns('ينصح التبريزي الراعي أن يتجنب كل forme من أشكال القهر')).toBe(false);
  });

  it('accepts a clean Arabic reply and a reply that only names one Latin term', () => {
    expect(replyHasForeignScriptRuns('العدل أساس السلوك الحسن في الحكم واستقرار المملكة.')).toBe(false);
    expect(replyHasForeignScriptRuns('يعمل مساعد Zazo على تلخيص الفكرة باختصار.')).toBe(false);
  });
});
