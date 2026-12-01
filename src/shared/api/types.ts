/** Re-export shared request/envelope types from `@mithra/api-client`. */
export type {
  ApiEnvelope,
  AuthTokensResponse,
  HttpMethod,
  RequestConfig,
  TokenPair,
} from '@mithra/api-client'

/** Request options the app's services accept. */
export type RequestOptions = { signal?: AbortSignal }
