-- Reparación de datos: Gym.subscriptionPlan (slug mostrado en el listado de gimnasios) quedó
-- desfasado cuando la suscripción se activaba por un pago (manual/Flow/transferencia).
-- Lo alinea con el plan de la suscripción TRIAL/ACTIVE vigente de cada gym.
UPDATE "Gym" g
SET "subscriptionPlan" = p."slug"
FROM (
  SELECT DISTINCT ON (s."gymId") s."gymId", s."planId"
  FROM "GymSubscription" s
  WHERE s."status" IN ('TRIAL', 'ACTIVE') AND s."endsAt" > NOW()
  ORDER BY s."gymId", s."endsAt" DESC
) cur
JOIN "FitAppPlan" p ON p."id" = cur."planId"
WHERE g."id" = cur."gymId" AND g."subscriptionPlan" <> p."slug";
