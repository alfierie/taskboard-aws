"""Generates docs/architecture.png. Run: pip install diagrams && python docs/diagram/architecture.py"""
import os
from diagrams import Cluster, Diagram, Edge
from diagrams.aws.compute import EC2, AutoScaling
from diagrams.aws.database import RDS
from diagrams.aws.network import ELB, InternetGateway
from diagrams.aws.storage import S3
from diagrams.aws.security import SecretsManager
from diagrams.aws.management import Cloudwatch, Cloudformation
from diagrams.aws.general import Users

out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "architecture")
graph = {"fontsize": "22", "pad": "0.4", "nodesep": "0.7", "ranksep": "0.9", "splines": "spline"}

with Diagram("TaskBoard on AWS (us-east-1) - as built", filename=out, show=False, direction="LR", graph_attr=graph, outformat="png"):
    users = Users("Users\n(browser / curl)")
    cfn = Cloudformation("CloudFormation\n(infra/template.yaml)")

    with Cluster("VPC 10.0.0.0/16"):
        igw = InternetGateway("Internet\nGateway")
        with Cluster("Public subnets (AZ-a 10.0.1.0/24, AZ-b 10.0.2.0/24)"):
            alb = ELB("Application\nLoad Balancer :80\nSG: 0.0.0.0/0 -> 80")
            with Cluster("Auto Scaling Group (min 1 / desired 2 / max 4, CPU 50%)\nSG: port 3000 from ALB only"):
                apps = [EC2("EC2 t3.micro\nNode.js API\nAZ-a"), EC2("EC2 t3.micro\nNode.js API\nAZ-b")]
            asg = AutoScaling("Auto Scaling\n(ELB health checks)")
        with Cluster("Private subnets (AZ-a 10.0.11.0/24, AZ-b 10.0.12.0/24), no internet route"):
            db = RDS("RDS MySQL 8.0\ndb.t3.micro, encrypted\nSG: 3306 from app only")

    s3 = S3("S3 bucket\nattachments (private,\nSSE, versioned)")
    sm = SecretsManager("Secrets Manager\nDB password, API key")
    cw = Cloudwatch("CloudWatch\nlogs, alarms,\ndashboard")

    users >> Edge(label="HTTP") >> igw >> alb
    alb >> Edge(label="/health checks") >> apps
    asg - Edge(style="dashed") - apps
    for a in apps:
        a >> Edge(label="SQL", color="darkgreen") >> db
    apps[0] >> Edge(label="objects + pre-signed URLs", color="orange") >> s3
    apps[1] >> Edge(color="orange") >> s3
    apps[0] >> Edge(label="GetSecretValue\n(LabRole)", style="dashed", color="firebrick") >> sm
    apps[1] >> Edge(label="logs + metrics", style="dotted", color="purple") >> cw
    cfn >> Edge(style="dotted", label="provisions") >> alb
