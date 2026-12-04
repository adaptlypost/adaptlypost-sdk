import type { HttpClient, RequestOptions } from '../http.js';
import type { RequestBody, ResponseBody } from '../types.js';

export class Labels {
  constructor(private readonly http: HttpClient) {}

  list(options?: RequestOptions): Promise<ResponseBody<'listLabels'>> {
    return this.http.get('/labels', undefined, options);
  }

  create(body: RequestBody<'createLabel'>, options?: RequestOptions): Promise<ResponseBody<'createLabel'>> {
    return this.http.post('/labels', body, options);
  }
}
