// Workflow topology is server-owned. Client coordinates never affect execution.
export const DRAFT_REVIEW = Object.freeze({
  id: 'draft-review',
  name: 'Draft & review',
  description: 'One draft, two independent checks, one final brief.',
  boundary: 'Read-only specialists: drafts, code review and test plans. No files are changed and no tests are executed.',
  slots: Object.freeze([
    Object.freeze({ id: 'drafter', name: 'Drafter', baseRole: 'builder', sigil: '◇', stage: 1, position: 3, description: 'Create the proposal or implementation draft.', lens: 'Create a complete draft with explicit assumptions. Return patches as text; do not claim files were changed.' }),
    Object.freeze({ id: 'reviewer', name: 'Reviewer', baseRole: 'reviewer', sigil: '⌖', stage: 2, position: 1, description: 'Find concrete bugs, risks and missing requirements.', lens: 'Audit the draft for correctness and security. Rank concrete findings by severity and cite evidence.' }),
    Object.freeze({ id: 'test-planner', name: 'Test planner', baseRole: 'analyst', sigil: 'Δ', stage: 2, position: 7, description: 'Design smoke checks and state what remains untested.', lens: 'Design reproducible smoke checks with commands or steps and expected outcomes. Label them NOT RUN; never invent test execution or passing results.' }),
    Object.freeze({ id: 'finalizer', name: 'Final brief', baseRole: 'strategist', sigil: '◎', stage: 3, position: 5, description: 'Reconcile the draft and both reviews; retain open issues.' }),
  ]),
  edges: Object.freeze([['drafter', 'reviewer'], ['drafter', 'test-planner'], ['reviewer', 'finalizer'], ['test-planner', 'finalizer']].map(Object.freeze)),
});

export function resolveConclaveWorkflow(input = {}) {
  if (!input.workflowId) return input;
  const invalid = message => Object.assign(new Error(message), { code: 'INVALID_CONCLAVE_WORKFLOW', status: 400 });
  if (input.workflowId !== DRAFT_REVIEW.id) throw invalid('Unknown Conclave workflow.');
  const assignments = input.workflowAssignments ?? {};
  if (!assignments || typeof assignments !== 'object' || Array.isArray(assignments)) throw invalid('Workflow assignments must map role IDs to model IDs.');
  for (const [id, providerId] of Object.entries(assignments)) {
    if (!DRAFT_REVIEW.slots.some(slot => slot.id === id) || typeof providerId !== 'string' || providerId.length > 128) {
      throw invalid('Invalid workflow role or model assignment.');
    }
  }
  const personas = DRAFT_REVIEW.slots.filter(slot => slot.stage < 3).map(slot => ({
    slug: slot.id, name: slot.name, baseRole: slot.baseRole, sigil: slot.sigil,
    lens: slot.lens, stance: slot.description, veto: '',
    providerId: assignments[slot.id]?.trim() || null,
  }));
  return { ...input, workflowId: DRAFT_REVIEW.id, mode: 'critique', autoCast: false,
    formationName: DRAFT_REVIEW.name, agents: personas.map(p => p.slug), personas,
    synthesisProviderId: assignments.finalizer?.trim() || null };
}
