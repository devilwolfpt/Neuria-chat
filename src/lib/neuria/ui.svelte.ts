class NeuriaUiState {
	skillsOpen = $state(false);
	pageSourceOpen = $state(false);
	bridgeSettingsOpen = $state(false);
	contextPreviewOpen = $state(false);
	contextPreviewConvId = $state<string>('');
}

export const neuriaUi = new NeuriaUiState();
