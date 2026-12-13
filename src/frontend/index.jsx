// Physis Impact — Jira issue panel (UI Kit, `render: native`).
// Renders the impact packet served by the resolver's `getImpact`.
// Deploy-time artifact: bundling needs @forge/react + the Forge CLI.
import React, { useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';
import { Text, Stack, Box, Heading, Spinner } from '@forge/react';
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

const Section = ({ heading, items }) => (
  <Box>
    <Heading size="small">{heading}</Heading>
    {items.length === 0 ? (
      <Text>— none</Text>
    ) : (
      items.map((item, i) => (
        <Text key={i}>{typeof item === 'string' ? item : JSON.stringify(item)}</Text>
      ))
    )}
  </Box>
);

const Panel = () => {
  const [packet, setPacket] = useState(null);
  const [err, setErr] = useState(null);

  useEffect(() => {
    invoke('getImpact')
      .then(setPacket)
      .catch((e) => setErr(String(e)));
  }, []);

  if (err) return <Text>{err}</Text>;
  if (!packet) return <Spinner label="Loading impact analysis" />;
  if (packet.error) return <Text>{packet.error}</Text>;

  const vm = viewmodel.toViewModel(packet);

  return (
    <Stack space="space.200">
      <Heading size="small">{vm.title}</Heading>
      <Text>{vm.subtitle}</Text>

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
    </Stack>
  );
};

export default Panel;