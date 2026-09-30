export default {
  title: 'Tax organizer',
  draftBadge: 'Draft',
  banner: {
    title: 'A draft organizer, not advice',
    body: 'Labels here are your own notes. Nothing on this screen is a filing instruction, a legal conclusion, or a computed result.',
    roleNote: 'Announced politely to screen readers, never blocking.',
  },
  consent: {
    title: 'Before you open the organizer',
    body: 'The organizer stores only your own review labels. It classifies nothing by itself and sends nothing anywhere.',
    grant: 'Open the organizer',
    decline: 'Not now',
  },
  explanation: {
    unknownTitle: 'Not reviewed yet',
    unknownBody: 'Nobody has recorded a label for this transaction in this pack.',
    reviewedTitle: 'Reviewed note',
    reviewedBody: 'A person recorded this label. It is a note, not a legal class.',
    overriddenTitle: 'Corrected note',
    overriddenBody: 'A person replaced the earlier label. Reason recorded: {{reason}}.',
  },
  exportNote: {
    title: 'Snapshots stay on this device',
    body: 'A snapshot carries your stored labels and exact amounts so an accountant can read them. Nothing is sent anywhere from this screen.',
  },
} as const
