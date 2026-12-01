import { handleOrganizeTasks, type ApiRequest, type ApiResponse } from '../_lib/aiHandlers.ts';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  return handleOrganizeTasks(req, res);
}
