import type { HttpClient, RequestOptions } from '../http.js';
import type { QueryParams, ResponseBody } from '../types.js';

export class PostingQueues {
  constructor(private readonly http: HttpClient) {}

  list(query?: QueryParams<'listPostingQueues'>, options?: RequestOptions): Promise<ResponseBody<'listPostingQueues'>> {
    return this.http.get('/posting-queues', query, options);
  }
}
