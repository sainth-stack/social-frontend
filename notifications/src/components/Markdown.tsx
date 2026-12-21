import { Fragment, useMemo } from 'react';
import { Linking, Platform, ScrollView, Text, View } from 'react-native';

import { useTheme } from '@/theme/tokens';
import { parseMarkdown, type Block, type Span } from '@/utils/markdown';

const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' });

/** Native rendering of assistant markdown: headings, lists, quotes, tables and inline styles. */
export function Markdown({ text }: { text: string }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return (
    <View className="gap-2.5">
      {blocks.map((block, index) => (
        <BlockView key={index} block={block} first={index === 0} />
      ))}
    </View>
  );
}

function isLabel(spans: Span[]) {
  const text = spans.map((span) => span.text).join('').trim();
  return spans.length === 1 && spans[0].bold === true && text.length <= 60 && !text.includes('\n');
}

function BlockView({ block, first }: { block: Block; first: boolean }) {
  const theme = useTheme();
  switch (block.type) {
    case 'heading':
      return (
        <Text accessibilityRole="header" className={`${first ? '' : 'mt-1.5'} ${block.level <= 2 ? 'text-[17px]' : 'text-[15px]'} font-bold leading-6 text-ink dark:text-white`}>
          <Spans spans={block.spans} />
        </Text>
      );
    case 'paragraph':
      if (isLabel(block.spans)) {
        return (
          <Text accessibilityRole="header" className={`${first ? '' : 'mt-1'} text-[15px] font-semibold leading-6 text-ink dark:text-white`}>
            {block.spans[0].text.replace(/:$/, '')}
          </Text>
        );
      }
      return (
        <Text selectable className="text-[15px] leading-6 text-ink dark:text-white">
          <Spans spans={block.spans} />
        </Text>
      );
    case 'list':
      return (
        <View className="gap-1.5">
          {block.items.map((item, index) => (
            <View key={index} className="flex-row" style={{ paddingLeft: item.depth * 18 }}>
              {item.number ? (
                <Text className="min-w-[22px] text-[15px] font-semibold leading-6 text-accent dark:text-accent-dark">{item.number}</Text>
              ) : (
                <View className="w-[18px] pt-[10px]">
                  <View
                    className="h-1.5 w-1.5 rounded-full"
                    style={item.depth === 0 ? { backgroundColor: theme.accent } : { borderWidth: 1.2, borderColor: theme.accent }}
                  />
                </View>
              )}
              <Text selectable className="flex-1 text-[15px] leading-6 text-ink dark:text-white">
                <Spans spans={item.spans} />
              </Text>
            </View>
          ))}
        </View>
      );
    case 'quote':
      return (
        <View className="rounded-r-xl border-l-[3px] border-accent bg-accent-soft px-3 py-2 dark:border-accent-dark dark:bg-canvas-dark">
          <Text selectable className="text-sm leading-5 text-ink dark:text-white">
            <Spans spans={block.spans} />
          </Text>
        </View>
      );
    case 'rule':
      return <View className="my-1 h-px bg-line dark:bg-line-dark" />;
    case 'table':
      return <Table header={block.header} rows={block.rows} />;
  }
}

const plain = (spans: Span[] | undefined) => (spans ?? []).map((span) => span.text).join('').trim();

function Table({ header, rows }: { header: Span[][]; rows: Span[][][] }) {
  const columns = Math.max(header.length, ...rows.map((row) => row.length));
  const layout = Array.from({ length: columns }, (_, index) => {
    const longest = Math.max(plain(header[index]).length * 1.15, ...rows.map((row) => plain(row[index]).length));
    const numeric = rows.length > 0 && rows.every((row) => /^[-+−]?[₹$]?\s?[\d,.]+%?[KkLM]?$/.test(plain(row[index])) || !plain(row[index]));
    return { width: Math.min(180, Math.max(60, longest * 7 + 20)), numeric };
  });
  const cell = (spans: Span[] | undefined, index: number, bold: boolean) => (
    <View key={index} className="px-2.5 py-2" style={{ width: layout[index].width }}>
      <Text className={`text-[13px] leading-5 ${bold ? 'font-semibold text-ink-muted' : 'text-ink dark:text-white'}`} style={layout[index].numeric ? { textAlign: 'right', fontVariant: ['tabular-nums'] } : undefined}>
        {spans ? <Spans spans={spans} /> : ''}
      </Text>
    </View>
  );
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
      <View className="overflow-hidden rounded-xl border border-line dark:border-line-dark">
        <View className="flex-row bg-canvas dark:bg-canvas-dark">
          {layout.map((_, index) => cell(header[index], index, true))}
        </View>
        {rows.map((row, rowIndex) => (
          <View key={rowIndex} className="flex-row border-t border-line dark:border-line-dark">
            {layout.map((_, index) => cell(row[index], index, false))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

function Spans({ spans }: { spans: Span[] }) {
  const theme = useTheme();
  return (
    <>
      {spans.map((span, index) => {
        if (!span.bold && !span.italic && !span.code && !span.href) return <Fragment key={index}>{span.text}</Fragment>;
        const href = span.href;
        return (
          <Text
            key={index}
            onPress={href ? () => void Linking.openURL(href) : undefined}
            style={[
              span.bold ? { fontWeight: '600' } : null,
              span.italic ? { fontStyle: 'italic' } : null,
              span.code ? { fontFamily: MONO, fontSize: 13, backgroundColor: theme.dark ? '#24262B' : '#EEF0F5' } : null,
              href ? { color: theme.accent, textDecorationLine: 'underline' } : null,
            ]}
          >
            {span.code ? ` ${span.text} ` : span.text}
          </Text>
        );
      })}
    </>
  );
}
