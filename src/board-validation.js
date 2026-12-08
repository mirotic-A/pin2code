import { findGpioPolarityConflicts } from './board-semantics.js';

export function assertBoardCanGenerate(contract) {
  // Recheck topology when loading saved contracts created before the rule existed.
  const conflicts = findGpioPolarityConflicts({ components: contract?.components ?? [], nets: contract?.nets ?? [] });
  const errors = [...(contract?.diagnostics ?? []).filter(item => item.severity === 'error'), ...conflicts];
  if (errors.length || contract?.stats?.errorCount > 0) {
    const unique = [...new Map(errors.map(item => [`${item.code}:${item.componentId ?? item.designator ?? ''}`, item])).values()];
    const error = new Error(`Board errors block generation: ${unique.map(item => item.message).join('; ') || 'recorded error count is nonzero'}`);
    error.code = 'BOARD_DIAGNOSTICS_ERROR';
    error.details = { diagnostics: unique };
    throw error;
  }
}
