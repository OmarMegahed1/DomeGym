# Frontend refresh strategy

After each frontend action, update local state from the API response when one is returned; for actions that return no body (e.g., reserving a spot or adding a trainer to a gym), refetch the affected lists/entities afterward.

An action counts as "created entity in the response" only when the endpoint returns 2xx with a JSON body; 2xx responses without a body (204, or 200 with an empty body) are successes with no created entity.
