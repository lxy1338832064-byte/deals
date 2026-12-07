import { handleAccounts } from '../../server/accounts.mjs';
export const onRequest = ({request,env}) => handleAccounts(request,env);
