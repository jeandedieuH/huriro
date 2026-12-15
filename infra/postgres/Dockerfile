# Postgres for Huriro: 19.x + pgvector + pgBackRest (§19.3).
# The initdb script provisions huriro_app/huriro_maint/huriro_auth roles on
# first boot; passwords come either from Docker secrets or boot-time
# provisioning via `huriro`.
#
# Major-pinned floating tag; production deployment files pin digests (§19.2).
FROM postgres:19-bookworm

RUN apt-get update \
	&& apt-get install -y --no-install-recommends ca-certificates postgresql-19-pgvector pgbackrest \
	&& rm -rf /var/lib/apt/lists/* \
	&& mkdir -p /etc/pgbackrest \
	&& ln -sf /var/run/postgresql/pgbackrest/pgbackrest.conf /etc/pgbackrest/pgbackrest.conf

COPY 10-huriro-provision.sh /docker-entrypoint-initdb.d/10-huriro-provision.sh
COPY huriro-pg-entrypoint.sh /usr/local/bin/huriro-pg-entrypoint.sh
COPY huriro-pg-backup.sh /usr/local/bin/huriro-pg-backup.sh
RUN chmod +x /docker-entrypoint-initdb.d/10-huriro-provision.sh \
	/usr/local/bin/huriro-pg-entrypoint.sh \
	/usr/local/bin/huriro-pg-backup.sh

ENTRYPOINT ["/usr/local/bin/huriro-pg-entrypoint.sh"]
CMD ["postgres"]

HEALTHCHECK --interval=10s --timeout=3s --retries=10 \
	CMD pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"
