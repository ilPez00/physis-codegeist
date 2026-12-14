// Physis Impact — Jira issue panel (UI Kit, `render: native`).
// Renders the impact packet served by the resolver's `getImpact`.
// Deploy-time artifact: bundling needs @forge/react + the Forge CLI.
import React, { useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';
import { Text, Stack, Box, Heading, Spinner, Button, Link } from '@forge/react';
import viewmodel from '../viewmodel';

const ScenarioCard = ({ node }) => {
  if (node.kind === 'contradiction') {
    return (
      <Box borderStyle="solid" borderColor="neutral" borderWidth="thin" padding="space.100">
        <Text weight="bold">{node.heading}</Text>
        <Text>
          {node.note === 'resolved' ? 'resolved' : 'no winner'} — both assertions preserved,
          not silently discarded
        </Text>
        {node.assertions.map((a, i) => (
          <Text key={i}>
            • {a.value} [{a.kind}] by {a.source}
            {a.at ? ` @ ${a.at}` : ''}
          </Text>
        ))}
      </Box>
    );
  }
  if (node.kind === 'withdrawal') {
    return (
      <Box borderStyle="solid" borderColor="neutral" borderWidth="thin" padding="space.100">
        <Text weight="bold">{node.heading}</Text>
        {node.note ? <Text>{node.note}</Text> : null}
        {node.lost.map((l, i) => (
          <Text key={i}>
            • LOST: {l.claim} — because {l.because || 'dependency'}
            {l.premiseSeq != null ? ` (premise seq ${l.premiseSeq})` : ''}
          </Text>
        ))}
      </Box>
    );
  }
  return (
    <Box borderStyle="solid" borderColor="neutral" borderWidth="thin" padding="space.100">
      <Text weight="bold">{node.heading}</Text>
      <Text>{node.text}</Text>
    </Box>
  );
};

const WhatIfCard = ({ node }) => (
  <Box borderStyle="solid" borderColor="neutral" borderWidth="thin" padding="space.100">
    <Text weight="bold">{node.heading}</Text>
    {node.lost.map((l, i) => (
      <Text key={i}>
        • LOST: {l.claim} (was {l.status}, premise seq {l.premiseSeq})
      </Text>
    ))}
    {node.unknownCoherence.map((f, i) => (
      <Text key={i}>
        • would enter code path: {f} — coherence UNKNOWN, not fabricated
      </Text>
    ))}
    {node.changes.map((c, i) => (
      <Text key={i}>
        ~ {c.what}: {c.base} then {c.scenario}
      </Text>
    ))}
    {node.stable && !node.lost.length && !node.unknownCoherence.length ? (
      <Text>no change vs base</Text>
    ) : null}
  </Box>
);

// Issue keys (DEMO-12) become browse links; everything else stays plain
// strings (UI Kit Text children must be strings/links — no <span> wrappers).
const LinkedText = ({ text }) => {
  const parts = String(text).split(/\b([A-Z][A-Z0-9]+-\d+)\b/g);
  return (
    <Text>
      {parts.map((part, i) =>
        /^[A-Z][A-Z0-9]+-\d+$/.test(part) ? (
          <Link key={i} href={`/browse/${part}`}>
            {part}
          </Link>
        ) : (
          part
        )
      )}
    </Text>
  );
};

// Structured items (Confluence) link their text when a url is present;
// plain strings go through the issue-key linkifier.
const SectionItem = ({ item }) => {
  if (item && typeof item === 'object' && item.url) {
    return (
      <Text>
        <Link href={item.url}>{item.text}</Link>
      </Text>
    );
  }
  const text = typeof item === 'string' ? item : (item && item.text) || JSON.stringify(item);
  return <LinkedText text={text} />;
};

const Section = ({ heading, items }) => (
  <Box>
    <Heading size="small">{heading}</Heading>
    {items.length === 0 ? (
      <Text>— none</Text>
    ) : (
      items.map((item, i) => <SectionItem key={i} item={item} />)
    )}
  </Box>
);

const Panel = () => {
  const [packet, setPacket] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [seedNote, setSeedNote] = useState(null);

  const load = () => {
    setBusy(true);
    return invoke('getImpact')
      .then((p) => {
        setPacket(p);
        setErr(null);
      })
      .catch((e) => setErr(String(e)))
      .finally(() => setBusy(false));
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onSeed = () => {
    setBusy(true);
    setSeedNote(null);
    invoke('seedDemo')
      .then((res) => {
        const c = (res && res.created) || {};
        setSeedNote(
          `Seeded DEMO: ${c.issues || 0} created, ${res.reused || 0} reused, ` +
            `${(res.gaps || []).length} page gap(s). Refreshing…`
        );
        return load();
      })
      .catch((e) => setSeedNote(`Seed failed: ${String(e)}`))
      .finally(() => setBusy(false));
  };

  if (err && !packet) return <Text>{err}</Text>;
  if (!packet) return <Spinner label="Loading impact analysis" />;
  if (packet.error) {
    return (
      <Stack space="space.100">
        <Text>{packet.error}</Text>
        <Text>Tip: seed the DEMO project, then open DEMO-1.</Text>
        <Button onClick={onSeed} isDisabled={busy}>
          Seed demo
        </Button>
        {seedNote ? <Text>{seedNote}</Text> : null}
      </Stack>
    );
  }

  const vm = viewmodel.toViewModel(packet);

  return (
    <Stack space="space.200">
      <Heading size="small">{vm.title}</Heading>
      <Text>{vm.subtitle}</Text>
      <Stack space="space.100">
        <Button onClick={load} isDisabled={busy}>
          Refresh
        </Button>
        <Button onClick={onSeed} isDisabled={busy} appearance="subtle">
          Seed demo
        </Button>
        {seedNote ? <Text>{seedNote}</Text> : null}
        {err ? <Text>{err}</Text> : null}
      </Stack>

      {vm.sections.map((section) => (
        <Section key={section.heading} heading={section.heading} items={section.items} />
      ))}

      {vm.scenarioNodes.length > 0 ? (
        <Box>
          <Heading size="small">Scenarios</Heading>
          <Stack space="space.100">
            {vm.scenarioNodes.map((n, i) => (
              <ScenarioCard key={i} node={n} />
            ))}
          </Stack>
        </Box>
      ) : null}

      {vm.whatifNodes.length > 0 ? (
        <Box>
          <Heading size="small">What if (counterfactual)</Heading>
          <Stack space="space.100">
            {vm.whatifNodes.map((n, i) => (
              <WhatIfCard key={i} node={n} />
            ))}
          </Stack>
        </Box>
      ) : null}

      {vm.demoScenariosHidden && packet.issue && /^DEMO-/.test(packet.issue.key || '') ? (
        <Stack space="space.050">
          <Text>Demo scenarios hidden — set the function variable below (see README Judge path):</Text>
          <Text weight="bold">PHYSIS_DEMO_SCENARIOS=1</Text>
        </Stack>
      ) : null}
    </Stack>
  );
};

export default Panel;