export type Language = 'en' | 'my' | 'zh';

export interface SolarPanel {
  id: string;
  manufacturer: string;
  model: string;
  pmaxW: number;
  vocV: number;
  vmpV: number;
  iscA: number;
  impA: number;
  tempCoeffVocPct: number; // e.g. -0.25 %/°C
  tempCoeffVmpPct: number; // e.g. -0.34 %/°C
  tempCoeffPmaxPct: number; // e.g. -0.30 %/°C
  cellType?: string;
}

export interface Inverter {
  id: string;
  manufacturer: string;
  model: string;
  acPowerKw: number;
  maxDcPowerW: number;
  maxDcVoltageV: number;
  startVoltageV: number;
  mpptMinV: number;
  mpptMaxV: number;
  nominalDcVoltageV: number;
  mpptCount: number;
  stringsPerMppt: number;
  stringsPerMpptList?: number[];
  maxImpPerMpptA: number;
  maxImpPerMpptList?: number[];
  maxIscPerMpptA: number;
  maxIscPerMpptList?: number[];
  phase: '1-Phase' | '3-Phase' | 'On Grid';
}

export interface SiteClimate {
  presetId: string;
  minAmbientTempC: number;
  maxAmbientTempC: number;
  cellTempRiseC: number; // e.g. 25 for open rack, 30 for flush roof
  vocSafetyMarginPct: number; // e.g. 0 to 5%
}

export interface ClimatePreset {
  id: string;
  nameEn: string;
  nameMy: string;
  nameZh: string;
  descriptionEn: string;
  descriptionMy: string;
  descriptionZh: string;
  minAmbientTempC: number;
  maxAmbientTempC: number;
  cellTempRiseC: number;
}

export interface MpptChannelConfig {
  mpptIndex: number; // 1-based
  stringsCount: number; // 0 .. inverter.stringsPerMppt
  panelsPerString: number;
  stringPanels?: number[];
}

export type ValidationSeverity = 'safe' | 'warning' | 'danger' | 'unused';

export interface MpptEvaluation {
  mpptIndex: number;
  stringsCount: number;
  panelsPerString: number;
  stringPanels: number[];
  totalPanels: number;
  totalPowerW: number;
  vocColdV: number;
  vocStcV: number;
  vmpHotV: number;
  vmpStcV: number;
  vmpColdV: number;
  totalImpA: number;
  totalIscA: number;
  maxStringsLimit: number;
  maxImpLimitA: number;
  maxIscLimitA: number;
  severity: ValidationSeverity;
  issues: {
    code:
      | 'OVERVOLTAGE_VOC'
      | 'BELOW_START_VOLTAGE'
      | 'BELOW_MPPT_HOT'
      | 'ABOVE_MPPT_COLD'
      | 'OVERCURRENT_ISC'
      | 'CLIPPING_IMP'
      | 'STRING_MISMATCH'
      | 'EXCEEDS_MAX_DC_POWER'
      | 'TOO_MANY_STRINGS'
      | 'OK';
    messageEn: string;
    messageMy: string;
    messageZh: string;
    level: ValidationSeverity;
  }[];
}

export interface StringSizingSummary {
  panelVocColdV: number;
  panelVocHotV: number;
  panelVmpHotV: number;
  panelVmpColdV: number;
  tCellHotC: number;
  tCellColdC: number;
  effectiveMaxDcVoltageV: number;
  minPanelsByMppt: number;
  minPanelsByStart: number;
  recommendedMinPanels: number;
  maxPanelsByMppt: number;
  maxPanelsByVoc: number;
  recommendedMaxPanels: number;
  optimalPanelsPerString: number;
  isRangeValid: boolean;
  mpptEvaluations: MpptEvaluation[];
  totalPanels: number;
  totalDcPowerW: number;
  dcAcRatio: number;
  maxRecommendedPanelsPerInverter: number;
  overallSeverity: ValidationSeverity;
  exceedsMaxDcPower: boolean;
}

export interface ViberContact {
  label: string;
  phone: string;
}

export interface SiteBranding {
  brandName: string;
  logoDataUrl: string;
  requireLicenseForUsers: boolean;
  telegramBotUsername: string;
  viberContacts: ViberContact[];
  customerAppUrl?: string;
  backendApiUrl?: string;
  licensePublicKeyJwk?: string;
  updatedAt?: string;
}

export type EquipmentRequestType = 'solar_panel' | 'inverter' | 'other';

export interface EquipmentRequest {
  id: string;
  requestType: EquipmentRequestType;
  brandModel: string;
  messageText: string;
  customerName: string;
  licenseKeyId: string;
  planName: string;
  deviceId: string;
  deviceLabel: string;
  attachmentName: string;
  attachmentMime: '' | 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
  attachmentDataUrl: string;
  status: 'pending' | 'completed';
  notifiedTelegram: boolean;
  createdAtIso: string;
}

export interface LicenseRecord {
  keyId: string;
  keyCode?: string;
  keyHash?: string;
  planName: string;
  durationDays: number;
  maxDevices?: number;
  expiresAtIso: string;
  status: 'active' | 'revoked';
  note: string;
  createdBy: string;
  createdAtIso?: string;
}

export interface ActivatedLicense {
  licenseKey: string;
  keyId: string;
  planName: string;
  maxDevices: number;
  expiresAtIso: string;
  activatedAtIso: string;
  proofSig?: string;
}

export interface LicenseLockNotice {
  reason: 'expired' | 'revoked' | 'device_limit' | 'invalid' | 'unverified_offline';
  message: string;
  expiredAtIso?: string;
}


