import { StyleSheet, Text, View } from 'react-native';

import { colors, fonts, radius } from '../theme';

// Renders the small Markdown subset HR policy files use: ## / ### headings, - and 1. lists, **bold**, | tables |.
// shortcut: no links, images or nested lists; add a Markdown library if policies start using them.
export function PolicyText({ body }: { body: string }) {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const out: React.ReactNode[] = [];
  let table: string[][] = [];

  const flushTable = () => {
    if (!table.length) return;
    const [head, ...rows] = table;
    rows.forEach((r, i) => out.push(
      <View key={`t${out.length}-${i}`} style={st.tableRow}>
        {r.map((cell, j) => (
          <Text key={j} style={st.p}>
            {head[j] ? <Text style={st.bold}>{head[j]}: </Text> : null}<Inline text={cell} />
          </Text>
        ))}
      </View>,
    ));
    table = [];
  };

  lines.forEach((raw, i) => {
    const l = raw.trim();
    if (l.startsWith('|')) {
      const cells = l.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) table.push(cells); // skip the |---| line
      return;
    }
    flushTable();
    if (!l || l === '---' || l.startsWith('```') || /^#\s/.test(l)) return; // the "# " title is shown in the header
    let m: RegExpMatchArray | null;
    if ((m = l.match(/^(#{2,6})\s+(.*)$/))) {
      out.push(<Text key={i} style={m[1].length === 2 ? st.h2 : st.h3} accessibilityRole="header"><Inline text={m[2]} /></Text>);
    } else if ((m = raw.match(/^(\s*)[-*]\s+(.*)$/))) {
      out.push(<Text key={i} style={[st.p, st.li, m[1].length > 1 && { paddingLeft: 28 }]}>{'•  '}<Inline text={m[2]} /></Text>);
    } else if ((m = l.match(/^(\d+)\.\s+(.*)$/))) {
      out.push(<Text key={i} style={[st.p, st.li]}>{`${m[1]}.  `}<Inline text={m[2]} /></Text>);
    } else {
      out.push(<Text key={i} style={st.p}><Inline text={l} /></Text>);
    }
  });
  flushTable();
  return <View>{out}</View>;
}

function Inline({ text }: { text: string }) {
  return <>{text.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <Text key={i} style={st.bold}>{part}</Text> : part))}</>;
}

const st = StyleSheet.create({
  h2: { fontFamily: fonts.heading, fontSize: 16, color: colors.navy, marginTop: 16, marginBottom: 6 },
  h3: { fontFamily: fonts.heading, fontSize: 14, color: colors.navy, marginTop: 12, marginBottom: 4 },
  p: { fontFamily: fonts.body, fontSize: 14, lineHeight: 21, color: colors.body2, marginBottom: 6 },
  li: { paddingLeft: 8 },
  bold: { fontFamily: fonts.strong, color: colors.graphite },
  tableRow: { backgroundColor: colors.bg, borderRadius: radius.icon, padding: 10, marginBottom: 8 },
});
