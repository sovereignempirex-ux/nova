export interface ChatModelInfo {
  id: string;
  provider: string;
  label: string;
  description: string;
  tier: 'free' | 'paid';
  supportsThinking: boolean;
  supportsImageInput: boolean;
  supportsImageOutput: boolean;
  supportsStreaming: boolean;
  supportedLanguages?: string[];
  verified?: boolean;
}

export interface ImageProviderInfo {
  id: string;
  providerSlug: string;
  label: string;
  description: string;
  tier: 'free' | 'paid';
  supportsAspect: boolean;
  verified?: boolean;
}

export type DetailedAvailabilityStatus =
  | 'Working'
  | 'Degraded'
  | 'Unavailable'
  | 'Not tested'
  | 'Authentication required'
  | 'Rate limited';

export interface HealthMatrixRow {
  providerId: string;
  providerName: string;
  providerSlug: string;
  apiEndpoint: string;
  endpointId: string;
  modelName: string;
  capability: string;
  connectionStatus: DetailedAvailabilityStatus;
  lastTestTime: string | null;
  responseTimeMs: number | null;
  successRatePct: number;
  errorRatePct: number;
  freeTierLimits: string;
  currentAvailability: string;
  lastError?: string;
}

export interface EndpointTestResultItem {
  id: string;
  providerId: string;
  providerSlug: string;
  providerName: string;
  endpointId: string;
  endpointName: string;
  endpointUrl: string;
  modelName: string;
  capability: string;
  dnsResolved: boolean;
  resolvedAddress?: string;
  httpStatus: number;
  responseTimeMs: number;
  validationPassed: boolean;
  validationDetails: string;
  sampleOutput?: string;
  status: DetailedAvailabilityStatus;
  errorMessage?: string;
  freeTierLimits: string;
  successRatePct: number;
  errorRatePct: number;
  testedAt: string;
}

export interface DiscoveredProviderEvaluationItem {
  providerName: string;
  slug: string;
  officialEndpoint: string;
  supportedModels: string[];
  capabilities: string[];
  authRequirement: string;
  freeTierLimits: string;
  rateLimits: string;
  contextLimits: string;
  imageGenerationAvailable: boolean;
  streamingSupport: boolean;
  commercialUseRestrictions: string;
  tierClassification: 'Keyless Free / Community' | 'Documented Free Tier (API Key)' | 'Limited Trial / Credit';
  currentAvailability: string;
  verifiedByNova: boolean;
}

export interface OpenSourceModelEvaluationItem {
  modelName: string;
  family: string;
  parameters: string;
  capabilities: string[];
  arabicSupport: 'Strong' | 'Moderate' | 'N/A';
  license: string;
  minHardwareEstimate: string;
  canRunOnCurrentNodeHost: boolean;
  hostingReality: string;
}

export interface RouterStatusSummary {
  freeTextCandidates: Array<{ modelId: string; provider: string; score: number; reason: string }>;
  freeImageCandidates: Array<{ modelId: string; provider: string; score: number; reason: string }>;
  freeMultimodalCandidates: Array<{ modelId: string; provider: string; score: number; reason: string }>;
  freeSearchCandidates: Array<{ modelId: string; provider: string; score: number; reason: string }>;
}

export interface ServerImageJob {
  id: string;
  prompt: string;
  provider: string;
  model: string;
  aspectRatio: string;
  imageSize: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  imageDataUrl?: string;
  externalUrl?: string;
  supabasePath?: string;
  supabaseSignedUrl?: string;
  caption?: string;
  errorMessage?: string;
  errorCode?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SupabaseStatusInfo {
  projectUrl: string;
  projectRef: string;
  bucket: string;
  bucketAccess: 'private';
  maxFileSizeBytes: number;
  allowedMimeTypes: string[];
  configured: boolean;
  keyType: 'service_role' | 'anon' | null;
  bucketReady: boolean;
  message: string;
}

export interface SupabasePlatformStats {
  configured: boolean;
  jobsCount: number | null;
  assetsCount: number | null;
  logsCount: number | null;
  endpointTestsCount: number | null;
}

export interface SourceSearchItem {
  id: string;
  source: string;
  title: string;
  snippet: string;
  url: string;
  meta: string;
  thumbnail?: string;
  videoId?: string;
  channelName?: string;
  duration?: string;
  views?: number;
  publishedAgo?: string;
  embedType?: 'youtube';
  embeddable?: boolean;
}

export interface InspectedMediaMetadata {
  url: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  acceptRanges: boolean;
}

export interface GatewayProviderItem {
  id: string;
  name: string;
  slug: string;
  baseUrl: string;
  apiStyle: string;
  authType: 'none' | 'env_api_key' | 'bearer' | 'oauth2';
  capabilities: string[];
  requestMethod: string;
  enabled: boolean;
  healthStatus: 'healthy' | 'degraded' | 'unavailable' | 'unknown';
  availabilityStatus?: DetailedAvailabilityStatus;
  lastCheckedAt?: string;
  lastError?: string;
  config: Record<string, unknown>;
  endpoints: Array<{
    id: string;
    name: string;
    method: 'GET' | 'POST';
    path: string;
    contentType: string;
    parameters: Array<{ name: string; location: string; required: boolean; description: string }>;
    capability: string;
    exampleRequest: string;
    verifiedResponseSchema?: string;
    knownLimitations?: string;
    lastTestedAt?: string;
    lastHttpStatus?: number;
  }>;
  createdAt: string;
  updatedAt: string;
}

export interface GatewayModelItem {
  id: string;
  name: string;
  providerId: string;
  providerSlug: string;
  modelIdentifier: string;
  capabilities: string[];
  supportedLanguages: string[];
  inputTypes: string[];
  outputTypes: string[];
  streamingSupport: boolean;
  active: boolean;
  verified: boolean;
  tier: 'free' | 'paid';
  description: string;
}

export interface GatewayFallbackRuleItem {
  id: string;
  capability: string;
  primaryProviderSlug: string;
  primaryModelId?: string;
  fallbackProviderSlug: string;
  fallbackModelId: string;
  requireCompatibleIo: boolean;
  priority: number;
  enabled: boolean;
}

export interface GatewayLogItem {
  id: string;
  requestId: string;
  providerSlug: string;
  modelId: string;
  endpoint: string;
  method: string;
  statusCode: number;
  durationMs: number;
  success: boolean;
  errorClass?: string;
  errorMessage?: string;
  redactedMeta: Record<string, unknown>;
  createdAt: string;
}

export interface SeoScoreCategoryItem {
  category: string;
  score: number;
  maxScore: number;
  deductions: string[];
}

export interface SeoPageItem {
  id: string;
  slug: string;
  path: string;
  pageType: string;
  lang: string;
  hreflangGroup?: string;
  title: string;
  description: string;
  h1: string;
  canonicalUrl: string;
  robots: string;
  status: 'draft' | 'published' | 'archived';
  indexingStatus: string;
  contentMarkdown: string;
  faqs?: Array<{ question: string; answer: string }>;
  internalLinks: Array<{ label: string; path: string }>;
  structuredData: Record<string, unknown>;
  seoScore: number;
  scoreBreakdown: SeoScoreCategoryItem[];
  updatedAt: string;
}

async function parseJsonResponse<T>(resp: Response): Promise<T> {
  const data = await resp.json().catch(() => null);
  if (!resp.ok) {
    const errMsg =
      data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : `HTTP ${resp.status}`;
    const err = new Error(errMsg) as Error & { code?: string; status?: number };
    if (data && typeof data === 'object' && 'code' in data && typeof data.code === 'string') {
      err.code = data.code;
    }
    err.status = resp.status;
    throw err;
  }
  return data as T;
}


export const novaApi = {
  chat: {
    getModels: async () => {
      const resp = await fetch('/api/chat/models');
      return parseJsonResponse<{
        models: ChatModelInfo[];
        config?: {
          freeAiProviderSlug: string;
          freeAiModelId: string;
          freeAiApiStyle: string;
          nezukoBaseUrl: string;
        };
      }>(resp);
    },
  },

  images: {
    getProviders: async () => {
      const resp = await fetch('/api/images/providers');
      return parseJsonResponse<{ providers: ImageProviderInfo[] }>(resp);
    },
    listJobs: async () => {
      const resp = await fetch('/api/images/jobs');
      return parseJsonResponse<{ jobs: ServerImageJob[] }>(resp);
    },
    getJob: async (jobId: string) => {
      const resp = await fetch(`/api/images/jobs/${encodeURIComponent(jobId)}`);
      return parseJsonResponse<{ job: ServerImageJob }>(resp);
    },
    generate: async (payload: {
      prompt: string;
      model: string;
      aspectRatio: string;
      imageSize: string;
    }) => {
      const resp = await fetch('/api/images/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      return parseJsonResponse<{ job: ServerImageJob }>(resp);
    },
    enhanceHd: async (url: string) => {
      const resp = await fetch('/api/images/hd', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      return parseJsonResponse<{ imageDataUrl: string; externalUrl?: string }>(resp);
    },
    analyze: async (imageBase64: string, mimeType: string) => {
      const resp = await fetch('/api/images/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64, mimeType }),
      });
      return parseJsonResponse<{
        recommendation: {
          upscaleFactor?: number;
          sharpness?: number;
          contrast?: number;
          brightness?: number;
          saturation?: number;
          denoise?: number;
          diagnosticSummary?: string;
        };
      }>(resp);
    },
  },

  supabase: {
    getStatus: async () => {
      const resp = await fetch('/api/supabase/status');
      return parseJsonResponse<SupabaseStatusInfo>(resp);
    },
    getSignedUrl: async (storagePath: string, expiresIn = 3600) => {
      const resp = await fetch(
        `/api/supabase/signed-url?path=${encodeURIComponent(storagePath)}&expiresIn=${expiresIn}`
      );
      return parseJsonResponse<{ signedUrl: string; expiresIn: number }>(resp);
    },
  },

  search: {
    web: async (query: string) => {
      const resp = await fetch('/api/search/web', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query }),
      });
      return parseJsonResponse<{
        answer: string;
        citations: Array<{ title: string; url: string }>;
      }>(resp);
    },
    sources: async (q: string, source: string) => {
      const resp = await fetch(
        `/api/search/sources?q=${encodeURIComponent(q)}&source=${encodeURIComponent(source)}`
      );
      return parseJsonResponse<{ results: SourceSearchItem[]; errors: string[] }>(resp);
    },
  },

  downloader: {
    getFormats: async () => {
      const resp = await fetch('/api/downloader/formats');
      return parseJsonResponse<{
        formats: Array<{ ext: string; mime: string; category: string; status: string }>;
        maxBytes: number;
      }>(resp);
    },
    inspect: async (url: string, mode: 'auto' | 'nezuko' | 'direct') => {
      const resp = await fetch('/api/downloader/inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, mode }),
      });
      return parseJsonResponse<{
        source: 'nezuko' | 'direct';
        metadata: InspectedMediaMetadata;
        variants?: InspectedMediaMetadata[];
      }>(resp);
    },
  },

  gatewayPublic: {
    getCatalog: async () => {
      const resp = await fetch('/api/gateway/catalog');
      return parseJsonResponse<{
        providers: GatewayProviderItem[];
        models: GatewayModelItem[];
      }>(resp);
    },
    getDocs: async () => {
      const resp = await fetch('/api/gateway/docs');
      return parseJsonResponse<{
        generatedAt: string;
        providers: GatewayProviderItem[];
        fallbackRules: GatewayFallbackRuleItem[];
      }>(resp);
    },
    getRouterStatus: async () => {
      const resp = await fetch('/api/gateway/router/status');
      return parseJsonResponse<{
        success: boolean;
        router: RouterStatusSummary;
      }>(resp);
    },
  },


  seoPublic: {
    getCatalog: async () => {
      const resp = await fetch('/api/seo/catalog');
      return parseJsonResponse<{ pages: SeoPageItem[] }>(resp);
    },
    getPage: async (path: string) => {
      const resp = await fetch(`/api/seo/page?path=${encodeURIComponent(path)}`);
      return parseJsonResponse<{
        page: SeoPageItem & {
          alternates: Array<{ hreflang: string; href: string }>;
          langMeta: { code: string; name: string; nativeName: string; dir: 'ltr' | 'rtl'; hreflang: string };
        };
      }>(resp);
    },
    getLanguages: async () => {
      const resp = await fetch('/api/seo/languages');
      return parseJsonResponse<{
        totalLanguages: number;
        languages: Array<{
          code: string;
          name: string;
          nativeName: string;
          dir: 'ltr' | 'rtl';
          hreflang: string;
          publishedPages: number;
          hasPublishedSeo: boolean;
        }>;
      }>(resp);
    },
  },

};
