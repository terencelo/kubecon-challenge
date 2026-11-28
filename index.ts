import * as pulumi from "@pulumi/pulumi";
import * as k8s from "@pulumi/kubernetes";

const config = new pulumi.Config();
const cargo = new pulumi.StackReference(config.require("cargo"))
const kubeconfig = cargo.getOutput("kubeconfig");
const replicas = config.getNumber("replicas") ?? 3;
const image = config.get("image") ?? "nginx:1.30.8-alpine";
const appLabels = { app: "nginx" };
// Standard labels applied to metadata of every resource (not used in selectors).
const commonLabels = {
	...appLabels,
	"app.kubernetes.io/name": "nginx",
	"app.kubernetes.io/managed-by": "pulumi",
};

const k8sProvider = new k8s.Provider("k8s-provider", {
	kubeconfig: kubeconfig,
});

const namespace = new k8s.core.v1.Namespace("nginx", {
	metadata: { name: "nginx", labels: commonLabels }
}, { provider: k8sProvider });

const nginxDeployment = new k8s.apps.v1.Deployment("nginx-deployment", {
	metadata: { namespace: namespace.metadata.name, labels: commonLabels },
	spec: {
		selector: { matchLabels: appLabels },
		replicas: replicas,
		template: {
			metadata: { labels: commonLabels },
			spec: {
				containers: [{
					name: "nginx",
					image: image,
					ports: [{
						name: "http",
						containerPort: 80,
					}],
					resources: {
						requests: { cpu: "50m", memory: "64Mi" },
						limits: { cpu: "200m", memory: "128Mi" },
					},
					readinessProbe: {
						httpGet: { path: "/", port: "http" },
						initialDelaySeconds: 5,
						periodSeconds: 10,
					},
					livenessProbe: {
						httpGet: { path: "/", port: "http" },
						initialDelaySeconds: 15,
						periodSeconds: 20,
					},
				}],
			},
		},
	},
}, { provider: k8sProvider });

const nginxService = new k8s.core.v1.Service("nginx-service", {
	metadata: {
		namespace: namespace.metadata.name,
		labels: commonLabels,
	},	
	spec: {
		type: "LoadBalancer",
		ports: [{
			port: 80,
			targetPort: 80,
		}],
		selector: { app: "nginx" },
	},
}, { provider: k8sProvider });

export const url = nginxService.status.loadBalancer.ingress[0].hostname;

// Keep at least one pod available during voluntary disruptions such as node drains.
const nginxPdb = new k8s.policy.v1.PodDisruptionBudget("nginx-pdb", {
	metadata: { namespace: namespace.metadata.name, labels: commonLabels },
	spec: {
		minAvailable: 1,
		selector: { matchLabels: appLabels },
	},
}, { provider: k8sProvider });

export const namespaceName = namespace.metadata.name;
export const deploymentName = nginxDeployment.metadata.name;
export const pdbName = nginxPdb.metadata.name;
